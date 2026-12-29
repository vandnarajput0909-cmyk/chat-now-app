const express = require('express');
const mongoose = require('mongoose');
const path = require('path');
const TelegramBot = require('node-telegram-bot-api');

const app = express();
app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const MONGODB_URI = process.env.MONGODB_URI;
const BOT_TOKEN = (process.env.BOT_TOKEN || '9233588941:AAExCKc9KZjK-UDspUNwIWRUCAEdxV7GnYU').trim();
const ADMIN_ID = (process.env.ADMIN_ID || '8516187208').trim();
const ADMIN_PIN = (process.env.ADMIN_PIN || '1234').trim();
const APP_URL = (process.env.RENDER_EXTERNAL_URL || 'https://chat-now-app-zttg.onrender.com').replace(/\/$/, '');
const CHAT_TTL_MS = 60 * 60 * 1000;

const escHtml = (s) => String(s || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

const profileSchema = new mongoose.Schema({
  profileId: { type: Number, unique: true },
  name: String, age: Number, city: String, bio: String, rating: Number, status: String, photo: String, voice: String
});

const userSchema = new mongoose.Schema({
  userId: { type: Number, unique: true },
  name: String, age: Number,
  blocked: { type: Boolean, default: false },
  expiresAt: { type: Number, default: 0 },
  activeGirlId: Number, activeGirlName: String,
  lastActive: { type: Date, default: Date.now }
});

const messageSchema = new mongoose.Schema({
  userId: Number, girlId: Number, sender: String, girlName: String,
  text: String, audio: String, image: String,
  tgMessageId: Number,
  replyTo: { text: String, sender: String },
  createdAt: { type: Date, default: Date.now }
});
messageSchema.index({ userId: 1, girlId: 1, _id: 1 });
messageSchema.index({ createdAt: 1 }, { expireAfterSeconds: 3900 });

const Profile = mongoose.model('Profile', profileSchema);
const UserSession = mongoose.model('UserSession', userSchema);
const Message = mongoose.model('Message', messageSchema);

let busyMode = false;
let pendingApproveUserId = null;

async function shuffleStatuses() {
  try {
    const all = await Profile.find({}, 'profileId').lean();
    if (!all.length) return;
    const ids = all.map(p => p.profileId).sort(() => Math.random() - 0.5);
    const ops = ids.map((id, idx) => {
      let status = 'Live';
      if (idx >= 55 && idx < 67) status = 'Busy Now';
      else if (idx >= 67) status = `Last seen ${Math.floor(Math.random() * 10) + 2} min ago`;
      return { updateOne: { filter: { profileId: id }, update: { status } } };
    });
    await Profile.bulkWrite(ops);
  } catch (e) { console.error("Shuffle error:", e.message); }
}

async function ensureProfiles() {
  const count = await Profile.countDocuments();
  if (count === 0) {
    const names = [
      "Priya","Neha","Sneha","Anjali","Riya","Kavya","Pooja","Simran","Shweta","Varsha",
      "Aarti","Aditi","Aishwarya","Akanksha","Alisha","Amisha","Ananya","Ankita","Anushka","Archana",
      "Bhavna","Bhumi","Chahat","Charu","Deepika","Devika","Disha","Divya","Esha","Garima",
      "Gauri","Geeta","Gunjan","Harshita","Heena","Isha","Ishita","Jahnvi","Jiya","Jyoti",
      "Kajal","Kanika","Karishma","Khushi","Kiran","Kirti","Komal","Kriti","Lavanya","Mahi",
      "Mahima","Mansi","Meera","Megha","Monika","Muskan","Naina","Nandini","Nidhi","Nikita",
      "Nisha","Pallavi","Pari","Payal","Prachi","Pragya","Preeti","Priyanka","Radhika","Rashi",
      "Rashmi","Ritu","Roshni","Sana","Sanaya"
    ];
    const cities = ["Jaipur","Delhi","Mumbai","Pune","Indore","Chandigarh","Bhopal","Bangalore"];
    const bios = [
      "Bubbly & fun, love late-night chats ❤️",
      "Music lover, sweet & friendly listener 🎧",
      "Easygoing, let's talk about life & fun 💕",
      "Always cheerful, waiting for your Hi 🌸",
      "Friendly vibe, let's share secrets 💬",
      "Chilled out, online right now to chat 😊"
    ];
    const docs = names.map((name, i) => ({
      profileId: i + 1, name, age: 19 + (i % 9), city: cities[i % cities.length],
      bio: bios[i % bios.length], rating: 310 + ((i * 137) % 2400),
      status: i < 55 ? 'Live' : (i < 67 ? 'Busy Now' : `Last seen ${(i % 8) + 2} min ago`),
      photo: `https://i.pravatar.cc/300?img=${(i % 45) + 1}`, voice: ""
    }));
    await Profile.insertMany(docs);
  }
  await shuffleStatuses();
}

mongoose.connect(MONGODB_URI)
  .then(() => { console.log("✅ MongoDB Connected"); ensureProfiles(); })
  .catch(err => console.error("❌ MongoDB Error:", err));

setInterval(shuffleStatuses, 40 * 60 * 1000);

setInterval(async () => {
  try {
    const all = await Profile.find({}, 'profileId').lean();
    const ops = all.map(p => ({
      updateOne: { filter: { profileId: p.profileId }, update: { $inc: { rating: Math.random() > 0.5 ? 4 : 3 } } }
    }));
    if (ops.length) await Profile.bulkWrite(ops);
  } catch (e) {}
}, 24 * 60 * 60 * 1000);

const bot = new TelegramBot(BOT_TOKEN);
app.post(`/bot${BOT_TOKEN}`, (req, res) => { bot.processUpdate(req.body); res.sendStatus(200); });

async function cleanupExpiredMessages() {
  try {
    const cutoff = new Date(Date.now() - CHAT_TTL_MS);
    const expired = await Message.find({ createdAt: { $lte: cutoff } }, '_id tgMessageId').limit(200).lean();
    if (!expired.length) return;
    await Promise.all(
      expired.filter(m => m.tgMessageId).map(m => bot.deleteMessage(ADMIN_ID, m.tgMessageId).catch(() => {}))
    );
    await Message.deleteMany({ _id: { $in: expired.map(m => m._id) } });
  } catch (e) { console.error("Cleanup error:", e.message); }
}
setInterval(cleanupExpiredMessages, 60 * 1000);

async function approveUser(uid, mins, notifyTg = true) {
  const expiresAt = Date.now() + mins * 60 * 1000;
  const user = await UserSession.findOneAndUpdate({ userId: uid }, { blocked: false, expiresAt, lastActive: new Date() }, { new: true });
  if (user) {
    await Message.create({
      userId: uid, girlId: user.activeGirlId || 1, sender: 'girl',
      girlName: user.activeGirlName || 'Chat Now',
      text: `✅ Payment Approved! Tumhara ${mins} minutes ka chat start ho gaya hai ❤️`
    });
    if (notifyTg) bot.sendMessage(ADMIN_ID, `✅ User <b>[ID: ${uid}] (${escHtml(user.name)})</b> approved for <b>${mins} minutes</b>!`, { parse_mode: 'HTML' });
    return true;
  }
  if (notifyTg) bot.sendMessage(ADMIN_ID, `❌ User [ID: ${uid}] nahi mila.`);
  return false;
}

bot.onText(/\/busy (on|off)/i, (msg, match) => {
  if (msg.chat.id.toString() !== ADMIN_ID) return;
  busyMode = match[1].toLowerCase() === 'on';
  bot.sendMessage(ADMIN_ID, busyMode ? "🟠 Busy Mode ON." : "🟢 Busy Mode OFF.");
});

bot.onText(/\/approve\s+(\d+)\s+(\d+)/i, async (msg, match) => {
  if (msg.chat.id.toString() !== ADMIN_ID) return;
  await approveUser(Number(match[1]), parseInt(match[2], 10));
});

bot.onText(/\/block\s+(\d+)/i, async (msg, match) => {
  if (msg.chat.id.toString() !== ADMIN_ID) return;
  await UserSession.findOneAndUpdate({ userId: Number(match[1]) }, { blocked: true, expiresAt: 0 });
  bot.sendMessage(ADMIN_ID, `🚫 User [ID: ${match[1]}] permanently BLOCKED.`);
});

bot.on('callback_query', async (query) => {
  try {
    if (query.message.chat.id.toString() !== ADMIN_ID) return bot.answerCallbackQuery(query.id, { text: "Not authorized" });
    const [action, targetId] = query.data.split('_');
    const uid = Number(targetId);
    if (action === 'block') {
      await UserSession.findOneAndUpdate({ userId: uid }, { blocked: true, expiresAt: 0 });
      await bot.answerCallbackQuery(query.id, { text: "User Blocked!" });
      bot.sendMessage(ADMIN_ID, `🚫 User [ID: ${uid}] permanently BLOCKED.`);
    } else if (action === 'approve') {
      pendingApproveUserId = uid;
      await bot.answerCallbackQuery(query.id, { text: "Enter minutes now" });
      bot.sendMessage(ADMIN_ID, `⏱️ User <b>[ID: ${uid}]</b> ko kitne minute dene hain?\n<i>Sirf number bhejo (5, 10, 15, 30, 60, 120, 180, 360)</i>`, { parse_mode: 'HTML' });
    }
  } catch (err) {}
});

bot.on('message', async (msg) => {
  if (msg.chat.id.toString() !== ADMIN_ID) return;
  if (pendingApproveUserId && msg.text && !msg.reply_to_message && /^\d+$/.test(msg.text.trim())) {
    const uid = pendingApproveUserId; pendingApproveUserId = null;
    await approveUser(uid, parseInt(msg.text.trim(), 10));
    return;
  }
  if (msg.reply_to_message) {
    const refText = msg.reply_to_message.text || msg.reply_to_message.caption || "";
    const match = refText.match(/(?:\[ID:|ID:)\s*(\d+)/);
    if (!match) return bot.sendMessage(ADMIN_ID, "⚠️ Is message mein User ID nahi mili. User ke message par swipe-reply karo.");
    const uid = Number(match[1]);
    const user = await UserSession.findOne({ userId: uid });
    if (!user) return bot.sendMessage(ADMIN_ID, `❌ User [ID: ${uid}] nahi mila.`);
    if (msg.text) {
      await Message.create({ userId: uid, girlId: user.activeGirlId || 1, sender: 'girl', girlName: user.activeGirlName || 'Girl', text: msg.text });
      bot.sendMessage(ADMIN_ID, `✔️ Sent to [ID: ${uid}] as ${user.activeGirlName || 'Girl'}`);
    } else if (msg.photo) {
      try {
        const fileUrl = await bot.getFileLink(msg.photo[msg.photo.length - 1].file_id);
        const buf = Buffer.from(await (await fetch(fileUrl)).arrayBuffer());
        await Message.create({ userId: uid, girlId: user.activeGirlId || 1, sender: 'girl', girlName: user.activeGirlName || 'Girl', text: msg.caption || '', image: `data:image/jpeg;base64,${buf.toString('base64')}` });
        bot.sendMessage(ADMIN_ID, `🖼️ Photo sent to [ID: ${uid}]!`);
      } catch (e) {}
    } else if (msg.voice || msg.audio) {
      try {
        const fileUrl = await bot.getFileLink(msg.voice ? msg.voice.file_id : msg.audio.file_id);
        const buf = Buffer.from(await (await fetch(fileUrl)).arrayBuffer());
        await Message.create({ userId: uid, girlId: user.activeGirlId || 1, sender: 'girl', girlName: user.activeGirlName || 'Girl', text: "🎤 Voice Message", audio: `data:audio/ogg;base64,${buf.toString('base64')}` });
        bot.sendMessage(ADMIN_ID, `🎤 Voice Note sent to [ID: ${uid}]!`);
      } catch (e) {}
    }
  }
});

app.get('/api/profiles', async (req, res) => {
  const rows = await Profile.find({}, '-photo').sort({ profileId: 1 }).lean();
  const profiles = rows.map(p => ({ ...p, photo: `/api/profile-photo/${p.profileId}` }));
  res.json({ profiles, busyMode });
});

app.get('/api/profile-photo/:id', async (req, res) => {
  const p = await Profile.findOne({ profileId: Number(req.params.id) }, 'photo').lean();
  if (!p || !p.photo) return res.status(404).end();
  if (p.photo.startsWith('http')) return res.redirect(p.photo);
  const m = p.photo.match(/^data:([^;]+);base64,(.+)$/);
  if (!m) return res.status(404).end();
  res.set('Content-Type', m[1]);
  res.set('Cache-Control', 'public, max-age=600');
  res.send(Buffer.from(m[2], 'base64'));
});

app.post('/api/profiles/update', async (req, res) => {
  const { pin, profileId, name, age, city, bio, rating, status, photo, voice } = req.body;
  if (pin !== ADMIN_PIN) return res.status(403).json({ error: 'Wrong PIN' });
  const updateData = {};
  if (name !== undefined) updateData.name = name;
  if (age !== undefined) updateData.age = Number(age);
  if (city !== undefined) updateData.city = city;
  if (bio !== undefined) updateData.bio = bio;
  if (rating !== undefined) updateData.rating = Number(rating);
  if (status !== undefined) updateData.status = status;
  if (photo !== undefined) updateData.photo = photo;
  if (voice !== undefined) updateData.voice = voice;
  const updated = await Profile.findOneAndUpdate({ profileId: Number(profileId) }, updateData, { new: true });
  res.json({ success: true, profile: updated });
});

app.post('/api/profiles/rate', async (req, res) => {
  const updated = await Profile.findOneAndUpdate({ profileId: Number(req.body.profileId) }, { $inc: { rating: 1 } }, { new: true });
  if (!updated) return res.status(404).json({ error: 'Not found' });
  res.json({ success: true, rating: updated.rating });
});

app.post('/api/admin/chats', async (req, res) => {
  if (req.body.pin !== ADMIN_PIN) return res.status(403).json({ error: 'Wrong PIN' });
  const users = await UserSession.find().sort({ lastActive: -1, userId: -1 }).limit(50).lean();
  const cutoff = new Date(Date.now() - CHAT_TTL_MS);
  const list = await Promise.all(users.map(async (u) => {
    const lastMsg = await Message.findOne({ userId: u.userId, createdAt: { $gt: cutoff } }).sort({ createdAt: -1 }).lean();
    return {
      userId: u.userId, name: u.name, age: u.age, blocked: u.blocked,
      expiresAt: u.expiresAt, now: Date.now(),
      girlId: u.activeGirlId || 1, girlName: u.activeGirlName || 'Priya',
      lastText: lastMsg ? (lastMsg.text || (lastMsg.image ? '🖼️ Photo' : '🎤 Audio')) : 'No active messages'
    };
  }));
  res.json({ chats: list });
});

app.post('/api/admin/reply', async (req, res) => {
  const { pin, userId, girlId, girlName, text, image, replyTo } = req.body;
  if (pin !== ADMIN_PIN) return res.status(403).json({ error: 'Wrong PIN' });
  await Message.create({ userId: Number(userId), girlId: Number(girlId), sender: 'girl', girlName, text: text || '', image: image || '', replyTo: replyTo || undefined });
  await UserSession.findOneAndUpdate({ userId: Number(userId) }, { lastActive: new Date() });
  res.json({ success: true });
});

app.post('/api/admin/action', async (req, res) => {
  const { pin, userId, action, mins } = req.body;
  if (pin !== ADMIN_PIN) return res.status(403).json({ error: 'Wrong PIN' });
  if (action === 'approve') await approveUser(Number(userId), Number(mins) || 5, false);
  else if (action === 'block') await UserSession.findOneAndUpdate({ userId: Number(userId) }, { blocked: true, expiresAt: 0 });
  res.json({ success: true });
});

app.post('/api/register', async (req, res) => {
  const { name, age } = req.body;
  const lastUser = await UserSession.findOne().sort({ userId: -1 }).lean();
  const nextId = lastUser ? lastUser.userId + 1 : 101;
  const user = await UserSession.create({ userId: nextId, name, age: Number(age) || 18, lastActive: new Date() });
  bot.sendMessage(ADMIN_ID, `❤️ <b>New User Joined!</b>\n🆔 [ID: ${nextId}]\n👤 Name: ${escHtml(name)}\n🎂 Age: ${user.age}`, { parse_mode: 'HTML' }).catch(() => {});
  res.json({ userId: user.userId, name: user.name, age: user.age, blocked: false, expiresAt: 0 });
});

app.get('/api/chat/:userId/:girlId', async (req, res) => {
  const user = await UserSession.findOne({ userId: Number(req.params.userId) }).lean();
  if (!user) return res.status(404).json({ error: 'Not found' });
  const q = {
    userId: Number(req.params.userId),
    girlId: Number(req.params.girlId),
    createdAt: { $gt: new Date(Date.now() - CHAT_TTL_MS) }
  };
  if (req.query.after && mongoose.isValidObjectId(req.query.after)) {
    q._id = { $gt: new mongoose.Types.ObjectId(req.query.after) };
  }
  const messages = await Message.find(q).sort({ _id: 1 }).lean();
  res.json({ blocked: user.blocked, expiresAt: user.expiresAt, now: Date.now(), busyMode, messages });
});

app.post('/api/chat/send', async (req, res) => {
  const { userId, girlId, girlName, text, image, replyTo } = req.body;
  const user = await UserSession.findOne({ userId: Number(userId) });
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (user.blocked) return res.json({ blocked: true });

  user.activeGirlId = Number(girlId); user.activeGirlName = girlName; user.lastActive = new Date();
  await user.save();

  if (!user.expiresAt || user.expiresAt < Date.now()) return res.json({ requirePayment: true });

  const saved = await Message.create({ userId: user.userId, girlId: Number(girlId), sender: 'user', girlName, text: text || '', image: image || '', replyTo: replyTo || undefined });
  const saveTgId = (sent) => {
    if (sent && sent.message_id) Message.updateOne({ _id: saved._id }, { tgMessageId: sent.message_id }).catch(() => {});
  };

  if (image) {
    const buffer = Buffer.from(image.replace(/^data:[^;]+;base64,/, ""), 'base64');
    bot.sendPhoto(ADMIN_ID, buffer, {
      caption: `🖼️ <b>[ID: ${user.userId}] ${escHtml(user.name)}</b> to <b>${escHtml(girlName)}</b>`, parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: "🚫 Block User", callback_data: `block_${user.userId}` }]] }
    }, { filename: 'chat.jpg', contentType: 'image/jpeg' }).then(saveTgId).catch(() => {});
  } else {
    bot.sendMessage(ADMIN_ID, `💌 <b>[ID: ${user.userId}] ${escHtml(user.name)}</b> to <b>${escHtml(girlName)}</b>:\n\n${escHtml(text)}`, {
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: "🚫 Block User", callback_data: `block_${user.userId}` }]] }
    }).then(saveTgId).catch(() => {});
  }
  res.json({ success: true });
});

app.post('/api/payment-proof', async (req, res) => {
  const { userId, girlId, girlName, imageBase64 } = req.body;
  const user = await UserSession.findOne({ userId: Number(userId) });
  if (!user || user.blocked) return res.status(403).json({ error: 'Blocked' });

  user.activeGirlId = Number(girlId); user.activeGirlName = girlName; user.lastActive = new Date();
  await user.save();

  try {
    const buffer = Buffer.from(imageBase64.replace(/^data:[^;]+;base64,/, ""), 'base64');
    await bot.sendPhoto(ADMIN_ID, buffer, {
      caption: `🧾 <b>Payment Proof Received!</b>\n🆔 [ID: ${user.userId}]\n👤 Name: ${escHtml(user.name)}\n💖 Girl: ${escHtml(girlName)}\n\n⚡ Fast Approve: <code>/approve ${user.userId} 5</code>`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: "✅ Approve", callback_data: `approve_${user.userId}` }, { text: "🚫 Block", callback_data: `block_${user.userId}` }]] }
    }, { filename: 'proof.jpg', contentType: 'image/jpeg' });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: 'Failed' }); }
});

const port = process.env.PORT || 3000;
app.listen(port, '0.0.0.0', () => {
  console.log(`❤️ Chat Now running on port ${port}`);
  bot.setWebHook(`${APP_URL}/bot${BOT_TOKEN}`, { allowed_updates: ['message', 'callback_query'] }).catch(() => {});
});
