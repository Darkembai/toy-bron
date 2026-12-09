"""Тапсырмаларды сақтайтын жеке Telegram бот (локальді, SQLite)."""
import os
import sqlite3
import logging
from datetime import datetime
from pathlib import Path

from telegram import (
    Update, ReplyKeyboardMarkup, InlineKeyboardButton, InlineKeyboardMarkup,
)
from telegram.ext import (
    Application, CommandHandler, MessageHandler, CallbackQueryHandler,
    ContextTypes, filters,
)

BASE = Path(__file__).parent
DB_PATH = BASE / "tasks.db"

BTN_ADD = "➕ Тапсырма қосу"
BTN_LIST = "📋 Тапсырмаларым"
BTN_DONE = "✅ Орындалғандар"
BTN_CLEAR = "🧹 Орындалғандарды өшіру"
MENU = ReplyKeyboardMarkup(
    [[BTN_ADD, BTN_LIST], [BTN_DONE, BTN_CLEAR]], resize_keyboard=True
)

logging.basicConfig(format="%(asctime)s %(levelname)s %(message)s", level=logging.INFO)
logging.getLogger("httpx").setLevel(logging.WARNING)


def load_env():
    env = BASE / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip())


# ---------- База ----------
def db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    with db() as c:
        c.execute("""CREATE TABLE IF NOT EXISTS tasks(
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            text TEXT NOT NULL,
            done INTEGER NOT NULL DEFAULT 0,
            created TEXT NOT NULL)""")
        c.execute("CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT)")


def get_owner():
    if os.environ.get("OWNER_ID"):
        return int(os.environ["OWNER_ID"])
    with db() as c:
        row = c.execute("SELECT value FROM settings WHERE key='owner'").fetchone()
    return int(row["value"]) if row else None


def set_owner(uid):
    with db() as c:
        c.execute("INSERT OR REPLACE INTO settings VALUES('owner', ?)", (str(uid),))


def add_task(text):
    with db() as c:
        c.execute("INSERT INTO tasks(text, created) VALUES(?, ?)",
                  (text, datetime.now().strftime("%d.%m.%Y %H:%M")))


def get_tasks(done):
    with db() as c:
        return c.execute("SELECT * FROM tasks WHERE done=? ORDER BY id", (done,)).fetchall()


# ---------- Рұқсат ----------
async def allowed(update: Update) -> bool:
    uid = update.effective_user.id
    owner = get_owner()
    if owner is None:
        set_owner(uid)
        return True
    if uid == owner:
        return True
    if update.callback_query:
        await update.callback_query.answer("Бұл бот жеке.", show_alert=True)
    else:
        await update.effective_message.reply_text("Кешіріңіз, бұл бот жеке қолдануға арналған.")
    return False


# ---------- Хэндлерлер ----------
async def start(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if not await allowed(update):
        return
    await update.message.reply_text(
        "Сәлем! 👋 Мен сіздің тапсырмаларыңызды сақтаймын.\n\n"
        "Тапсырманы жай ғана маған жазыңыз — мен оны сақтап қоямын.\n"
        "Бірнеше тапсырманы бірден қосу үшін әрқайсысын жаңа жолдан жазыңыз.\n\n"
        "Төмендегі менюден тапсырмаларыңызды көре аласыз.",
        reply_markup=MENU,
    )


def task_list_markup(tasks, done):
    rows = []
    for i, t in enumerate(tasks, 1):
        if done:
            rows.append([
                InlineKeyboardButton(f"↩️ {i}", callback_data=f"undo:{t['id']}"),
                InlineKeyboardButton(f"🗑 {i}", callback_data=f"del:{t['id']}"),
            ])
        else:
            rows.append([
                InlineKeyboardButton(f"✅ {i}", callback_data=f"done:{t['id']}"),
                InlineKeyboardButton(f"🗑 {i}", callback_data=f"del:{t['id']}"),
            ])
    return InlineKeyboardMarkup(rows) if rows else None


def render(done):
    tasks = get_tasks(done)
    if not tasks:
        text = "Орындалған тапсырма жоқ." if done else "Тапсырмаларыңыз жоқ 🎉"
        return text, None
    title = "✅ Орындалғандар:" if done else "📋 Тапсырмаларыңыз:"
    lines = [title, ""]
    for i, t in enumerate(tasks, 1):
        mark = "☑️" if done else "▫️"
        lines.append(f"{i}. {mark} {t['text']}  ({t['created']})")
    return "\n".join(lines), task_list_markup(tasks, done)


async def show_list(update: Update, ctx: ContextTypes.DEFAULT_TYPE, done=0):
    text, markup = render(done)
    await update.message.reply_text(text, reply_markup=markup)


async def on_text(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if not await allowed(update):
        return
    msg = update.message.text.strip()
    if msg == BTN_LIST:
        return await show_list(update, ctx, 0)
    if msg == BTN_DONE:
        return await show_list(update, ctx, 1)
    if msg == BTN_ADD:
        return await update.message.reply_text(
            "Тапсырманы жазыңыз ✍️ (бірнешеуі болса — әрқайсысын жаңа жолдан)",
            reply_markup=MENU)
    if msg == BTN_CLEAR:
        with db() as c:
            n = c.execute("DELETE FROM tasks WHERE done=1").rowcount
        return await update.message.reply_text(f"🧹 {n} орындалған тапсырма өшірілді.",
                                               reply_markup=MENU)

    items = [l.strip(" -•\t") for l in msg.splitlines() if l.strip(" -•\t")]
    for it in items:
        add_task(it)
    if len(items) == 1:
        reply = f"✅ Сақталды: {items[0]}"
    else:
        reply = f"✅ {len(items)} тапсырма сақталды."
    await update.message.reply_text(reply, reply_markup=MENU)


async def on_button(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if not await allowed(update):
        return
    q = update.callback_query
    action, tid = q.data.split(":")
    with db() as c:
        if action == "done":
            c.execute("UPDATE tasks SET done=1 WHERE id=?", (tid,))
            note, view = "Орындалды ✅", 0
        elif action == "undo":
            c.execute("UPDATE tasks SET done=0 WHERE id=?", (tid,))
            note, view = "Қайта тізімге қосылды", 1
        else:
            done_row = c.execute("SELECT done FROM tasks WHERE id=?", (tid,)).fetchone()
            view = done_row["done"] if done_row else 0
            c.execute("DELETE FROM tasks WHERE id=?", (tid,))
            note = "Өшірілді 🗑"
    await q.answer(note)
    text, markup = render(view)
    await q.edit_message_text(text, reply_markup=markup)


async def cmd_list(update: Update, ctx: ContextTypes.DEFAULT_TYPE):
    if await allowed(update):
        await show_list(update, ctx, 0)


def main():
    load_env()
    token = os.environ.get("BOT_TOKEN")
    if not token or token.startswith("123456789:"):
        raise SystemExit("BOT_TOKEN табылмады. .env файлына токеніңізді жазыңыз.")
    init_db()
    app = Application.builder().token(token).build()
    app.add_handler(CommandHandler("start", start))
    app.add_handler(CommandHandler("list", cmd_list))
    app.add_handler(CallbackQueryHandler(on_button))
    app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, on_text))
    print("Бот іске қосылды. Тоқтату үшін Ctrl+C басыңыз.")
    app.run_polling()


if __name__ == "__main__":
    main()
