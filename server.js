
const express = require("express");
const http = require("http");
const crypto = require("crypto");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

const ADMIN_PASSWORD = "Mythoria_Admin#2026";
const ADMIN_SECRET = crypto.randomBytes(32).toString("hex");

const sessions = new Set();
const users = new Map();
const ranks = new Map();
const bannedUsers = new Set();
const roomMessages = new Map();
const lastMessageTime = new Map();

const RANKS = [
  "Owner",
  "Admin",
  "Moderator",
  "Junior Moderator",
  "Helper"
];

app.use(express.json());
app.use(express.static("public"));

app.get("/health", (req, res) => {
  res.send("MYTHORIA MEETING is online!");
});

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

app.post("/api/admin/login", (req, res) => {
  const { password } = req.body;

  if (password !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: "Wrong password" });
  }

  const token = crypto
    .createHmac("sha256", ADMIN_SECRET)
    .update(crypto.randomBytes(32).toString("hex"))
    .digest("hex");

  sessions.add(token);

  res.json({ success: true, token });
});

app.get("/api/admin/stats", isAdmin, (req, res) => {
  const onlineUsers = [];

  for (const [socketId, user] of users) {
    onlineUsers.push({
      socketId,
      username: user.username,
      room: user.room,
      rank: ranks.get(user.username) || "Helper"
    });
  }

  const rooms = [];

  for (const [roomId, socketIds] of io.sockets.adapter.rooms) {
    if (!io.sockets.sockets.has(roomId)) {
      rooms.push({
        name: roomId,
        users: socketIds.size
      });
    }
  }

  res.json({
    online: onlineUsers.length,
    onlineUsers,
    rooms
  });
});

app.post("/api/admin/rank", isAdmin, (req, res) => {
  const { username, rank } = req.body;

  if (
    typeof username !== "string" ||
    !RANKS.includes(rank)
  ) {
    return res.status(400).json({ error: "Invalid username or rank" });
  }

  if (username === "AxeOne" && rank !== "Owner") {
    return res.status(403).json({ error: "Owner cannot be demoted" });
  }

  if (rank === "Owner" && username !== "AxeOne") {
    return res.status(403).json({ error: "Owner rank is reserved" });
  }

  ranks.set(username, rank);
  res.json({ success: true });
});

app.post("/api/admin/disconnect", isAdmin, (req, res) => {
  const { socketId } = req.body;
  const target = io.sockets.sockets.get(socketId);

  if (!target) {
    return res.status(404).json({ error: "User not found" });
  }

  if (users.get(socketId)?.username === "AxeOne") {
    return res.status(403).json({ error: "Cannot kick Owner" });
  }

  target.disconnect(true);
  res.json({ success: true });
});

app.post("/api/admin/ban", isAdmin, (req, res) => {
  const { username } = req.body;

  if (typeof username !== "string" || username === "AxeOne") {
    return res.status(400).json({ error: "Invalid username" });
  }

  bannedUsers.add(username);

  for (const [socketId, user] of users) {
    if (user.username === username) {
      io.sockets.sockets.get(socketId)?.disconnect(true);
    }
  }

  res.json({ success: true });
});

app.post("/api/admin/unban", isAdmin, (req, res) => {
  const { username } = req.body;

  if (typeof username !== "string") {
    return res.status(400).json({ error: "Invalid username" });
  }

  bannedUsers.delete(username);
  res.json({ success: true });
});

// Socket.IO
io.on("connection", (socket) => {
  console.log("User connected:", socket.id);

  // Join meeting room
  socket.on("join-room", (data) => {
    const roomId =
      typeof data === "string" ? data : data?.roomId;

    const username =
      typeof data === "string" ? "Guest" : data?.username;

    if (
      typeof roomId !== "string" ||
      !/^[a-zA-Z0-9_-]{1,50}$/.test(roomId) ||
      typeof username !== "string" ||
      !/^[a-zA-Z0-9_-]{2,20}$/.test(username)
    ) {
      socket.emit("join-error", "Invalid room or username");
      return;
    }

    if (bannedUsers.has(username)) {
      socket.emit("join-error", "You are banned");
      return;
    }

    // Leave previous room if joining another one
    const previousUser = users.get(socket.id);

    if (previousUser) {
      socket.leave(previousUser.room);
      socket.to(previousUser.room).emit("user-left", previousUser.username);
    }

    if (!ranks.has(username)) {
      ranks.set(username, username === "AxeOne" ? "Owner" : "Helper");
    }

    socket.join(roomId);

    users.set(socket.id, {
      username,
      room: roomId
    });

    // Send previous messages to the joining user
    socket.emit("chat-history", roomMessages.get(roomId) || []);

    socket.to(roomId).emit("user-joined", username);

    console.log(username, "joined room:", roomId);
  });

  // Live chat
  socket.on("chat-message", (data) => {
    const user = users.get(socket.id);

    if (!user) return;

    const message =
      typeof data === "string" ? data : data?.message;

    if (
      typeof message !== "string" ||
      !message.trim() ||
      message.length > 500
    ) {
      return;
    }

    // Basic message rate limit
    const now = Date.now();
    const lastTime = lastMessageTime.get(socket.id) || 0;

    if (now - lastTime < 700) return;

    lastMessageTime.set(socket.id, now);

    const chatMessage = {
      username: user.username,
      message: message.trim(),
      time: now
    };

    if (!roomMessages.has(user.room)) {
      roomMessages.set(user.room, []);
    }

    const history = roomMessages.get(user.room);
    history.push(chatMessage);

    // Keep only the latest 100 messages per room
    if (history.length > 100) {
      history.shift();
    }

    io.to(user.room).emit("chat-message", chatMessage);
  });

  socket.on("disconnect", () => {
    const user = users.get(socket.id);

    if (user) {
      socket.to(user.room).emit("user-left", user.username);
    }

    users.delete(socket.id);
    lastMessageTime.delete(socket.id);

    console.log("User disconnected:", socket.id);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`MYTHORIA MEETING running on port ${PORT}`);
});
