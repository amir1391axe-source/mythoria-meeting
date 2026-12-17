
const express = require("express");
const http = require("http");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = "Mythoria_Admin#2026";
const ADMIN_SECRET = crypto.randomBytes(32).toString("hex");

const CHANGE_COOLDOWN = 50 * 24 * 60 * 60 * 1000;
const USERNAME_FILE = path.join(__dirname, "usernames.json");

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

let profiles = {};

function loadProfiles() {
  try {
    if (fs.existsSync(USERNAME_FILE)) {
      profiles = JSON.parse(fs.readFileSync(USERNAME_FILE, "utf8"));
    }
  } catch {
    profiles = {};
  }
}

function saveProfiles() {
  fs.writeFileSync(USERNAME_FILE, JSON.stringify(profiles, null, 2));
}

loadProfiles();

app.use(express.json());
app.use(express.static("public"));

app.get("/health", (req, res) => {
  res.send("MYTHORIA MEETING is online!");
});

app.get("/admin", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});

// USERNAME SYSTEM

function validUserId(id) {
  return typeof id === "string" &&
    /^[a-zA-Z0-9_-]{20,80}$/.test(id);
}

function validUsername(name) {
  return typeof name === "string" &&
    /^[a-zA-Z0-9_-]{2,20}$/.test(name);
}

function findUsername(name) {
  return Object.values(profiles).some(
    p => p.username.toLowerCase() === name.toLowerCase()
  );
}

app.post("/api/username/create", (req, res) => {
  const { userId, username } = req.body;

  if (!validUserId(userId) || !validUsername(username)) {
    return res.status(400).json({
      error: "Username must be 2-20 characters."
    });
  }

  if (username.toLowerCase() === "axeone") {
    return res.status(403).json({
      error: "This username is reserved."
    });
  }

  if (profiles[userId]) {
    return res.status(409).json({
      error: "You already have a username."
    });
  }

  if (findUsername(username)) {
    return res.status(409).json({
      error: "This username is already taken."
    });
  }

  profiles[userId] = {
    username,
    lastChanged: Date.now()
  };

  saveProfiles();

  res.json({
    success: true,
    username
  });
});

app.post("/api/username/change", (req, res) => {
  const { userId, username } = req.body;

  if (!validUserId(userId) || !validUsername(username)) {
    return res.status(400).json({
      error: "Invalid username."
    });
  }

  const profile = profiles[userId];

  if (!profile) {
    return res.status(404).json({
      error: "Create a username first."
    });
  }

  if (profile.username.toLowerCase() === "axeone") {
    return res.status(403).json({
      error: "Owner username cannot be changed here."
    });
  }

  if (username.toLowerCase() === "axeone") {
    return res.status(403).json({
      error: "This username is reserved."
    });
  }

  if (findUsername(username)) {
    return res.status(409).json({
      error: "This username is already taken."
    });
  }

  const remaining = CHANGE_COOLDOWN -
    (Date.now() - profile.lastChanged);

  if (remaining > 0) {
    const days = Math.ceil(remaining / (24 * 60 * 60 * 1000));

    return res.status(429).json({
      error: `You can change your username in ${days} days.`,
      daysRemaining: days
    });
  }

  profile.username = username;
  profile.lastChanged = Date.now();

  saveProfiles();

  res.json({
    success: true,
    username
  });
});

app.get("/api/username/:userId", (req, res) => {
  const userId = req.params.userId;

  if (!validUserId(userId)) {
    return res.status(400).json({ error: "Invalid user ID." });
  }

  const profile = profiles[userId];

  if (!profile) {
    return res.json({ exists: false });
  }

  const remaining = Math.max(
    0,
    CHANGE_COOLDOWN - (Date.now() - profile.lastChanged)
  );

  res.json({
    exists: true,
    username: profile.username,
    canChange: remaining === 0,
    daysRemaining: Math.ceil(
      remaining / (24 * 60 * 60 * 1000)
    )
  });
});

// ADMIN AUTHENTICATION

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
    return res.status(401).json({
      error: "Wrong password"
    });
  }

  const token = crypto
    .createHmac("sha256", ADMIN_SECRET)
    .update(crypto.randomBytes(32).toString("hex"))
    .digest("hex");

  sessions.add(token);

  res.json({ success: true, token });
});

// ADMIN STATS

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

// CHANGE RANK

app.post("/api/admin/rank", isAdmin, (req, res) => {
  const { username, rank } = req.body;

  if (
    typeof username !== "string" ||
    !RANKS.includes(rank)
  ) {
    return res.status(400).json({
      error: "Invalid username or rank"
    });
  }

  if (username === "AxeOne" && rank !== "Owner") {
    return res.status(403).json({
      error: "Owner cannot be demoted"
    });
  }

  if (rank === "Owner" && username !== "AxeOne") {
    return res.status(403).json({
      error: "Owner rank is reserved"
    });
  }

  ranks.set(username, rank);
  res.json({ success: true });
});

// KICK USER

app.post("/api/admin/disconnect", isAdmin, (req, res) => {
  const { socketId } = req.body;
  const target = io.sockets.sockets.get(socketId);

  if (!target) {
    return res.status(404).json({
      error: "User not found"
    });
  }

  if (users.get(socketId)?.username === "AxeOne") {
    return res.status(403).json({
      error: "Cannot kick Owner"
    });
  }

  target.disconnect(true);
  res.json({ success: true });
});

// BAN USER

app.post("/api/admin/ban", isAdmin, (req, res) => {
  const { username } = req.body;

  if (
    typeof username !== "string" ||
    username === "AxeOne"
  ) {
    return res.status(400).json({
      error: "Invalid username"
    });
  }

  bannedUsers.add(username);

  for (const [socketId, user] of users) {
    if (user.username === username) {
      io.sockets.sockets.get(socketId)?.disconnect(true);
    }
  }

  res.json({ success: true });
});

// UNBAN USER

app.post("/api/admin/unban", isAdmin, (req, res) => {
  const { username } = req.body;

  if (typeof username !== "string") {
    return res.status(400).json({
      error: "Invalid username"
    });
  }

  bannedUsers.delete(username);
  res.json({ success: true });
});

// SOCKET.IO

io.on("connection", (socket) => {
  console.log("User connected:", socket.id);

  socket.on("join-room", (data) => {
    const roomId =
      typeof data === "string" ? data : data?.roomId;

    const username =
      typeof data === "string" ? "Guest" : data?.username;

    const userId =
      typeof data === "object" ? data?.userId : null;

    if (
      typeof roomId !== "string" ||
      !/^[a-zA-Z0-9_-]{1,50}$/.test(roomId) ||
      !validUsername(username)
    ) {
      socket.emit("join-error", "Invalid room or username");
      return;
    }

    if (bannedUsers.has(username)) {
      socket.emit("join-error", "You are banned");
      return;
    }

    if (userId && profiles[userId]?.username !== username) {
      socket.emit("join-error", "Username does not match your profile");
      return;
    }

    if (!ranks.has(username)) {
      ranks.set(username, username === "AxeOne" ? "Owner" : "Helper");
    }

    const existingPeers = [];

    for (const [socketId, user] of users) {
      if (user.room === roomId) {
        existingPeers.push({
          id: socketId,
          username: user.username
        });
      }
    }

    socket.join(roomId);

    users.set(socket.id, {
      username,
      room: roomId,
      userId
    });

    socket.emit("room-peers", existingPeers);

    socket.to(roomId).emit("peer-joined", {
      id: socket.id,
      username
    });

    socket.to(roomId).emit("user-joined", username);

    console.log(username, "joined room:", roomId);
  });

  // CHAT

  socket.on("chat-message", (message) => {
    const user = users.get(socket.id);
    if (!user || typeof message !== "string") return;

    const cleanMessage = message.trim().slice(0, 1000);
    if (!cleanMessage) return;

    const now = Date.now();
    const last = lastMessageTime.get(socket.id) || 0;

    if (now - last < 700) return;

    lastMessageTime.set(socket.id, now);

    const chatItem = {
      username: user.username,
      message: cleanMessage,
      time: now
    };

    if (!roomMessages.has(user.room)) {
      roomMessages.set(user.room, []);
    }

    const history = roomMessages.get(user.room);
    history.push(chatItem);

    if (history.length > 100) history.shift();

    io.to(user.room).emit("chat-message", chatItem);
  });

  socket.on("get-chat-history", () => {
    const user = users.get(socket.id);
    if (!user) return;

    socket.emit(
      "chat-history",
      roomMessages.get(user.room) || []
    );
  });

  // WEBRTC SIGNALING

  socket.on("peer-offer", ({ target, offer }) => {
    const user = users.get(socket.id);
    if (!user || !users.has(target)) return;

    if (users.get(target).room !== user.room) return;

    io.to(target).emit("peer-offer", {
      from: socket.id,
      offer
    });
  });

  socket.on("peer-answer", ({ target, answer }) => {
    const user = users.get(socket.id);
    if (!user || !users.has(target)) return;

    if (users.get(target).room !== user.room) return;

    io.to(target).emit("peer-answer", {
      from: socket.id,
      answer
    });
  });

  socket.on("peer-ice", ({ target, candidate }) => {
    const user = users.get(socket.id);
    if (!user || !users.has(target)) return;

    if (users.get(target).room !== user.room) return;

    io.to(target).emit("peer-ice", {
      from: socket.id,
      candidate
    });
  });

  // LEAVE ROOM

  socket.on("leave-room", () => {
    const user = users.get(socket.id);
    if (!user) return;

    socket.to(user.room).emit("peer-left", socket.id);
    socket.leave(user.room);
    users.delete(socket.id);
  });

  // DISCONNECT

  socket.on("disconnect", () => {
    const user = users.get(socket.id);

    if (user) {
      socket.to(user.room).emit("peer-left", socket.id);
      users.delete(socket.id);
    }

    lastMessageTime.delete(socket.id);
    console.log("User disconnected:", socket.id);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`MYTHORIA MEETING running on port ${PORT}`);
});
