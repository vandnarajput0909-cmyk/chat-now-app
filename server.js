const express = require('express');
const mongoose = require('mongoose');
const path = require('path');
const TelegramBot = require('node-telegram-bot-api');

const app = express();
app.use(express.json({ limit: '15mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const MONGODB_URI = process.env.MONGODB_URI;
const BOT_TOKEN = (process.env.BOT_TOKEN || '9233588941:AAExCKc9KZjK-UDspUNwIWRUCAEdxV7GnYU').trim();
const ADMIN_ID = (process.env.ADMIN_ID || '8516187208').trim();
const ADMIN_PIN = (process.env.ADMIN_PIN || '1234').trim();
const APP_URL = (process.env.RENDER_EXTERNAL_URL || 'https://chat-now-app-zttg.onrender.com').replace(/\/$/, '');

const profileSchema = new mongoose.Schema({
  profileId: { type: Number, unique: true },
  name: String,
  age: Number,
  city: String,
  bio: String,
  rating: Number,
  status: String,
  photo: String
});

const userSchema = new mongoose.Schema({
  userId: { type: Number, unique: true },
  name: String,
  email: String,
  blocked: { type: Boolean, default: false },
  expiresAt: { type: Number, default: 0 },
  activeGirlId: Number,
  activeGirlName: String
});

const messageSchema = new mongoose.Schema({
  userId: Number,
  girlId: Number,
  sender: String,
  girlName: String,
  text: String,
  audio: String,
  createdAt: { type: Date, default: Date.now }
});

const Profile = mongoose.model('Profile', profileSchema);
const UserSession = mongoose.model('UserSession', userSchema);
const Message = mongoose.model('Message', messageSchema);

let busyMode = false;
let pendingApproveUserId = null;

async function seedProfilesIfEmpty() {
  const count = await Profile.countDocuments();
  if (count > 0) return;

  const names = [
    "Priya", "Neha", "Sneha", "Anjali", "Riya", "Kavya", "Pooja", "Simran", "Shweta", "Varsha",
    "Aarti", "Aditi", "Aishwarya", "Akanksha", "Alisha", "Amisha", "Ananya", "Ankita", "Anushka", "Archana",
    "Bhavna", "Bhumi", "Chahat", "Charu", "Deepika", "Devika", "Disha", "Divya", "Esha", "Garima",
    "Gauri", "Geeta", "Gunjan", "Harshita", "Heena", "Isha", "Ishita", "Jahnvi", "Jiya", "Jyoti",
    "Kajal", "Kanika", "Karishma", "Khushi", "Kiran", "Kirti", "Komal", "Kriti", "Lavanya", "Mahi",
    "Mahima", "Mansi", "Meera", "Megha", "Monika", "Muskan", "Naina", "Nandini", "Nidhi", "Nikita",
    "Nisha", "Pallavi", "Pari", "Payal", "Prachi", "Pragya", "Preeti", "Priyanka", "Radhika", "Rashi",
    "Rashmi", "Ritu", "Roshni", "Sana", "Sanaya"
  ];
  const cities = ["Jaipur", "Delhi", "Mumbai", "Pune", "Indore", "Chandigarh", "Bhopal", "Bangalore"];
  const bios = [
    "Bubbly & fun, love late-night chats ❤️",
    "Music lover, sweet & friendly listener 🎧",
    "Easygoing, let's talk about life & fun 💕",
    "Always cheerful, waiting for your Hi 🌸",
    "Friendly vibe, let's share secrets 💬",
    "Chilled out, online right now to chat 😊"
  ];
  const ratings = [2578, 312, 784, 212, 736, 627, 538, 1420, 895, 456, 1120, 678, 934, 389, 1845];
  const lastSeens = ["Last seen 3 min ago", "Last seen 5 min ago", "Last seen 7 min ago", "Last seen 10 min ago", "Last seen 12 min ago"];

  const docs = names.map((name, i) => {
    let status = "Live";
    if (i >= names.length - 5) {
      status = lastSeens[i - (names.length - 5)];
    } else if (i >= names.length - 20) {
      status = "Busy Now";
    }
    return {
      profileId: i + 1,
      name,
      age: 19 + (i % 9),
      city: cities[i % cities.length],
      bio: bios[i % bios.length],
      rating: ratings[i % ratings.length] + (i > 14 ? i * 5 : 0),
      status,
      photo: `https://i.pravatar.cc/300?img=${(i % 45) + 1}`
    };
  });

  await Profile.insertMany(docs);
  console.log("✅ 75 Profiles saved to MongoDB!");
}

mongoose.connect(MONGODB_URI)
  .then(() => {
    console.log("✅ MongoDB Connected");
    seedProfilesIfEmpty();
  })
  .catch(err => console.error("❌ MongoDB Error:", err));

// Webhook Mode (No Polling)
const bot = new TelegramBot(BOT_TOKEN);

app.post(`/bot${BOT_TOKEN}`, (req, res) => {
  bot.processUpdate(req.body);
  res.sendStatus(200);
});

async function approveUser(uid, mins) {
  const expiresAt = Date.now() + mins * 60 * 1000;
  const user = await UserSession.findOneAndUpdate(
    { userId: uid },
    { blocked: false, expiresAt },
    { new: true }
  );

  if (user) {
    await Message.create({
      userId: uid,
      girlId: user.activeGirlId || 1,
      sender: 'girl',
      girlName: user.activeGirlName || 'Chat Now',
      text: `✅ Payment Approved! Tumhara ${mins} minutes ka chat start ho gaya hai ❤️`
    });
    bot.sendMessage(ADMIN_ID, `✅ User <b>[ID: ${uid}] (${user.name})</b> approved for <b>${mins} minutes</b>!`, { parse_mode: 'HTML' });
  } else {
    bot.sendMessage(ADMIN_ID, `❌ User [ID: ${uid}] nahi mila.`);
  }
}

bot.onText(/\/busy (on|off)/i, (msg, match) => {
  if (msg.chat.id.toString() !== ADMIN_ID) return;
  busyMode = match[1].toLowerCase() === 'on';
  bot.sendMessage(ADMIN_ID, busyMode ? "🟠 Busy Mode ON ho gaya hai." : "🟢 Busy Mode OFF ho gaya hai.");
});

// Direct Command: /approve 101 5
bot.onText(/\/approve\s+(\d+)\s+(\d+)/i, async (msg, match) => {
  if (msg.chat.id.toString() !== ADMIN_ID) return;
  const uid = Number(match[1]);
  const mins = parseInt(match[2], 10);
  await approveUser(uid, mins);
});

// Direct Command: /block 101
bot.onText(/\/block\s+(\d+)/i, async (msg, match) => {
  if (msg.chat.id.toString() !== ADMIN_ID) return;
  const uid = Number(match[1]);
  await UserSession.findOneAndUpdate({ userId: uid }, { blocked: true, expiresAt: 0 });
  bot.sendMessage(ADMIN_ID, `🚫 User [ID: ${uid}] ko permanently BLOCK kar diya gaya hai.`);
});

bot.on('callback_query', async (query) => {
  try {
    if (query.message.chat.id.toString() !== ADMIN_ID) {
      return bot.answerCallbackQuery(query.id, { text: "Not authorized" });
    }
    const [action, targetId] = query.data.split('_');
    const uid = Number(targetId);

    if (action === 'block') {
      await UserSession.findOneAndUpdate({ userId: uid }, { blocked: true, expiresAt: 0 });
      await bot.answerCallbackQuery(query.id, { text: "User Blocked!" });
      bot.sendMessage(ADMIN_ID, `🚫 User [ID: ${uid}] ko permanently BLOCK kar diya gaya hai.`);
    } else if (action === 'approve') {
      pendingApproveUserId = uid;
      await bot.answerCallbackQuery(query.id, { text: "Enter minutes now" });
      bot.sendMessage(
        ADMIN_ID,
        `⏱️ User <b>[ID: ${uid}]</b> ko kitne minute dene hain?\n\n<i>Sirf number likh kar bhejo (jaise: 2, 5, 10, 30, 60, 120, 180, 720)</i>`,
        { parse_mode: 'HTML' }
      );
    }
  } catch (err) {
    console.error("Callback Error:", err.message);
  }
});

bot.on('message', async (msg) => {
  if (msg.chat.id.toString() !== ADMIN_ID) return;

  if (pendingApproveUserId && msg.text && !msg.reply_to_message && /^\d+$/.test(msg.text.trim())) {
    const mins = parseInt(msg.text.trim(), 10);
    const uid = pendingApproveUserId;
    pendingApproveUserId = null;
    await approveUser(uid, mins);
    return;
  }

  if (msg.reply_to_message) {
    const refText = msg.reply_to_message.text || msg.reply_to_message.caption || "";
    const match = refText.match(/\[ID:\s*(\d+)\]/);
    if (!match) return;

    const uid = Number(match[1]);
    const user = await UserSession.findOne({ userId: uid });
    if (!user) return;

    if (msg.text) {
      await Message.create({
        userId: uid,
        girlId: user.activeGirlId || 1,
        sender: 'girl',
        girlName: user.activeGirlName || 'Girl',
        text: msg.text
      });
      bot.sendMessage(ADMIN_ID, `✔️ Sent to [ID: ${uid}] as ${user.activeGirlName || 'Girl'}`);
    } else if (msg.voice || msg.audio) {
      try {
        const fileId = msg.voice ? msg.voice.file_id : msg.audio.file_id;
        const fileUrl = await bot.getFileLink(fileId);
        const response = await fetch(fileUrl);
        const buf = Buffer.from(await response.arrayBuffer());
        const audioData = `data:audio/ogg;base64,${buf.toString('base64')}`;

        await Message.create({
          userId: uid,
          girlId: user.activeGirlId || 1,
          sender: 'girl',
          girlName: user.activeGirlName || 'Girl',
          text: "🎤 Voice Message",
          audio: audioData
        });
        bot.sendMessage(ADMIN_ID, `🎤 Voice Note sent to [ID: ${uid}]!`);
      } catch (e) {
        bot.sendMessage(ADMIN_ID, "❌ Voice note send karne mein error aaya.");
      }
    }
  }
});

app.get('/api/profiles', async (req, res) => {
  const profiles = await Profile.find().sort({ profileId: 1 });
  res.json({ profiles, busyMode });
});

app.post('/api/profiles/update', async (req, res) => {
  const { pin, profileId, name, age, city, bio, rating, status, photo } = req.body;
  if (pin !== ADMIN_PIN) return res.status(403).json({ error: 'Wrong PIN' });

  const updated = await Profile.findOneAndUpdate(
    { profileId: Number(profileId) },
    { name, age: Number(age), city, bio, rating: Number(rating), status, photo },
    { new: true }
  );
  res.json({ success: true, profile: updated });
});

app.post('/api/register', async (req, res) => {
  const { name, email } = req.body;
  const lastUser = await UserSession.findOne().sort({ userId: -1 });
  const nextId = lastUser ? lastUser.userId + 1 : 101;

  const user = await UserSession.create({ userId: nextId, name, email });
  bot.sendMessage(ADMIN_ID, `❤️ <b>New User Joined Chat Now!</b>\n🆔 ID: <code>${nextId}</code>\n👤 Name: ${name}\n📧 Email: ${email}`, { parse_mode: 'HTML' }).catch(() => {});
  res.json({ userId: user.userId, name: user.name, blocked: false, expiresAt: 0 });
});

app.get('/api/chat/:userId/:girlId', async (req, res) => {
  const userId = Number(req.params.userId);
  const girlId = Number(req.params.girlId);
  const user = await UserSession.findOne({ userId });
  if (!user) return res.status(404).json({ error: 'Not found' });

  const messages = await Message.find({ userId, girlId }).sort({ createdAt: 1 });
  res.json({
    blocked: user.blocked,
    expiresAt: user.expiresAt,
    now: Date.now(),
    busyMode,
    messages
  });
});

app.post('/api/chat/send', async (req, res) => {
  const { userId, girlId, girlName, text } = req.body;
  const user = await UserSession.findOne({ userId: Number(userId) });
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.blocked) return res.json({ blocked: true });

  user.activeGirlId = Number(girlId);
  user.activeGirlName = girlName;
  await user.save();

  if (!user.expiresAt || user.expiresAt < Date.now()) {
    return res.json({ requirePayment: true });
  }

  await Message.create({ userId: user.userId, girlId: Number(girlId), sender: 'user', girlName, text });

  bot.sendMessage(
    ADMIN_ID,
    `💌 <b>[ID: ${user.userId}] ${user.name}</b> to <b>${girlName}</b>:\n\n${text}`,
    {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[{ text: "🚫 Block User", callback_data: `block_${user.userId}` }]]
      }
    }
  ).catch(() => {});

  res.json({ success: true });
});

app.post('/api/payment-proof', async (req, res) => {
  const { userId, girlId, girlName, imageBase64 } = req.body;
  const user = await UserSession.findOne({ userId: Number(userId) });
  if (!user || user.blocked) return res.status(403).json({ error: 'Blocked' });

  user.activeGirlId = Number(girlId);
  user.activeGirlName = girlName;
  await user.save();

  try {
    const base64Data = imageBase64.replace(/^data:[^;]+;base64,/, "");
    const buffer = Buffer.from(base64Data, 'base64');

    await bot.sendPhoto(
      ADMIN_ID,
      buffer,
      {
        caption: `🧾 <b>Payment Proof Received!</b>\n🆔 [ID: ${user.userId}]\n👤 Name: ${user.name}\n💖 Girl: ${girlName}\n\n⚡ Fast Approve: <code>/approve ${user.userId} 5</code>`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[
            { text: "✅ Approve", callback_data: `approve_${user.userId}` },
            { text: "🚫 Block", callback_data: `block_${user.userId}` }
          ]]
        }
      },
      { filename: 'proof.jpg', contentType: 'image/jpeg' }
    );
    res.json({ success: true });
  } catch (e) {
    console.error("sendPhoto Error:", e.message);
    res.status(500).json({ error: 'Failed to send proof' });
  }
});

const port = process.env.PORT || 3000;
app.listen(port, '0.0.0.0', () => {
  console.log(`❤️ Chat Now running on port ${port}`);
  bot.setWebHook(`${APP_URL}/bot${BOT_TOKEN}`, {
    allowed_updates: ['message', 'callback_query']
  })
    .then(() => console.log(`✅ Webhook Active on ${APP_URL}`))
    .catch(err => console.error("❌ Webhook Error:", err.message));
});
