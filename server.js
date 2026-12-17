
const express = require("express");
const http = require("http");
const crypto = require("crypto");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// تنظیمات ادمین
const ADMIN_PASSWORD =
  process.env.ADMIN_PASSWORD || "ChangeThis_Admin_2026!";

const ADMIN_SECRET =
  process.env.SESSION_SECRET ||
  crypto.randomBytes(32).toString("hex");

const sessions = new Set();
const bannedUsers = new Set();

app.use(express.json());
app.use(express.static("public"));

app.get("/health", (req, res) => {
  res.send("MYTHORIA MEETING is online!");
});

// صفحه ورود و پنل مدیریت
app.get("/admin", (req, res) => {
  res.sendFile(__dirname + "/public/admin.html");
});

function isAdmin(req, res, next) {
  const token = req.headers.authorization;

  if (!token || !sessions.has(token)) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  next();
}

// ورود ادمین
app.post("/api/admin/login", (req, res) => {
  const { password } = req.body;

  if (typeof password !== "string" ||
      password.length > 200 ||
      password !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: "Wrong password" });
  }

  const token = crypto
    .createHmac("sha256", ADMIN_SECRET)
    .update(crypto.randomBytes(32).toString("hex"))
    .digest("hex");

  sessions.add(token);

  res.json({ success: true, token });
});

// اطلاعات کاربران و اتاق‌ها
app.get("/api/admin/stats", isAdmin, (req, res) => {
  const rooms = [];

  for (const [roomId, sockets] of io.sockets.adapter.rooms) {
    if (!io.sockets.sockets.has(roomId)) {
      rooms.push({
        name: roomId,
        users: sockets.size
      });
    }
  }

  res.json({
    online: io.sockets.sockets.size,
    rooms
  });
});

// قطع اتصال کاربر
app.post("/api/admin/disconnect", isAdmin, (req, res) => {
  const { socketId } = req.body;
  const target = io.sockets.sockets.get(socketId);

  if (!target) {
    return res.status(404).json({ error: "User not found" });
  }

  target.disconnect(true);
  res.json({ success: true });
});

io.use((socket, next) => {
  if (bannedUsers.has(socket.handshake.address)) {
    return next(new Error("Access denied"));
  }
  next();
});

io.on("connection", (socket) => {
  console.log("User connected:", socket.id);

  socket.on("join-room", (roomId) => {
    if (typeof roomId !== "string" ||
        !/^[a-zA-Z0-9_-]{1,50}$/.test(roomId)) return;

    socket.join(roomId);
    socket.to(roomId).emit("user-joined", socket.id);
  });

  socket.on("disconnect", () => {
    console.log("User disconnected:", socket.id);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`MYTHORIA MEETING running on port ${PORT}`);
});
