const express = require('express');
const mongoose = require('mongoose');
const path = require('path');
const TelegramBot = require('node-telegram-bot-api');

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Environment Variables (Render par MONGODB_URI daalna hai)
const MONGODB_URI = process.env.MONGODB_URI;
const BOT_TOKEN = process.env.BOT_TOKEN || '9233588941:AAExCKc9KZjK-UDspUNwIWRUCAEdxV7GnYU';
const ADMIN_ID = process.env.ADMIN_ID || '9286931884';
const ADMIN_PIN = process.env.ADMIN_PIN || '1234';

// ==========================================
// 1. MONGODB SCHEMAS (PERMANENT DATA)
// ==========================================
const profileSchema = new mongoose.Schema({
  profileId: { type: Number, unique: true },
  name: String,
  age: Number,
  city: String,
  bio: String,
  rating: Number,
  status: String, // "Live", "Busy Now", "Last seen 3 min ago", etc.
  photo: String   // Direct Gallery Base64 ya URL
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
  sender: String, // 'user' or 'girl'
  girlName: String,
  text: String,
  audio: String,  // Voice note base64
  createdAt: { type: Date, default: Date.now }
});

const Profile = mongoose.model('Profile', profileSchema);
const UserSession = mongoose.model('UserSession', userSchema);
const Message = mongoose.model('Message', messageSchema);

let busyMode = false;
let pendingApproveUserId = null;

// ==========================================
// 2. AUTO-SEED 75 GIRLS ON FIRST RUN
// ==========================================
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
  console.log("✅ 75 Profiles permanently saved to MongoDB!");
}

mongoose.connect(MONGODB_URI)
  .then(() => {
    console.log("✅ MongoDB Connected");
    seedProfilesIfEmpty();
  })
  .catch(err => console.error("❌ MongoDB Error:", err));

// ==========================================
// 3. TELEGRAM ADMIN BOT (APPROVE / BLOCK / REPLY / VOICE)
// ==========================================
const bot = new TelegramBot(BOT_TOKEN, { polling: true });
bot.on("polling_error", () => {});

bot.onText(/\/busy (on|off)/i, (msg, match) => {
  if (msg.chat.id.toString() !== ADMIN_ID) return;
  busyMode = match[1].toLowerCase() === 'on';
  bot.sendMessage(ADMIN_ID, busyMode ? "🟠 Busy Mode ON ho gaya hai." : "🟢 Busy Mode OFF ho gaya hai.");
});

// Approve / Block Button Click Handler
bot.on('callback_query', async (query) => {
  if (query.message.chat.id.toString() !== ADMIN_ID) return;
  const [action, targetId] = query.data.split('_');
  const uid = Number(targetId);

  if (action === 'block') {
    await UserSession.findOneAndUpdate({ userId: uid }, { blocked: true, expiresAt: 0 });
    bot.answerCallbackQuery(query.id, { text: "User Blocked!" });
    bot.sendMessage(ADMIN_ID, `🚫 User [ID: ${uid}] ko permanently BLOCK kar diya gaya hai.`);
  }
  else if (action === 'approve') {
    pendingApproveUserId = uid;
    bot.answerCallbackQuery(query.id, { text: "Enter minutes now" });
    bot.sendMessage(ADMIN_ID, `⏱️ User <b>[ID: ${uid}]</b> ko kitne minute dene hain?\n\n<i>Sirf number likh kar bhejo (jaise: 5, 10, 15, 30, 60, 720)</i>`, { parse_mode: 'HTML' });
  }
});

// Admin Messages: Minutes Input OR Live Reply (Text + Voice Note)
bot.on('message', async (msg) => {
  if (msg.chat.id.toString() !== ADMIN_ID) return;

  // 1. Agar Approve dabane ke baad Minutes bheje hain
  if (pendingApproveUserId && msg.text && !msg.reply_to_message && /^\d+$/.test(msg.text.trim())) {
    const mins = parseInt(msg.text.trim(), 10);
    const uid = pendingApproveUserId;
    pendingApproveUserId = null;

    const expiresAt = Date.now() + mins * 60 * 1000;
    const user = await UserSession.findOneAndUpdate({ userId: uid }, { blocked: false, expiresAt }, { new: true });

    if (user) {
      await Message.create({
        userId: uid,
        girlId: user.activeGirlId || 1,
        sender: 'girl',
        girlName: user.activeGirlName || 'Chat Now',
        text: `✅ Payment Approved! Tumhara ${mins} minutes ka chat start ho gaya hai ❤️`
      });
      bot.sendMessage(ADMIN_ID, `✅ User <b>[ID: ${uid}] (${user.name})</b> approved for <b>${mins} minutes</b>! Ab unke messages aayenge toh swipe karke reply kar dena.`, { parse_mode: 'HTML' });
    }
    return;
  }

  // 2. Agar Admin ne kisi user ke message par SWIPE/REPLY kiya hai
  if (msg.reply_to_message) {
    const refText = msg.reply_to_message.text || msg.reply_to_message.caption || "";
    const match = refText.match(/\[ID:\s*(\d+)\]/);
    if (!match) return;

    const uid = Number(match[1]);
    const user = await UserSession.findOne({ userId: uid });
    if (!user) return;

    // Text Reply
    if (msg.text) {
      await Message.create({
        userId: uid,
        girlId: user.activeGirlId || 1,
        sender: 'girl',
        girlName: user.activeGirlName || 'Girl',
        text: msg.text
      });
      bot.sendMessage(ADMIN_ID, `✔️ Sent to [ID: ${uid}] as ${user.activeGirlName || 'Girl'}`);
    }
    // Voice Note Reply (₹2,999 Plan ke liye)
    else if (msg.voice || msg.audio) {
      try {
        const fileId = msg.voice ? msg.voice.file_id : msg.audio.file_id;
        const fileUrl = await bot.getFileLink(fileId);
        const res
        
