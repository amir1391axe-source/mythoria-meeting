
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

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "Mythoria_Admin#2026";
const OWNER_PASSWORD = process.env.OWNER_PASSWORD;

const USERNAME_FILE = path.join(__dirname, "usernames.json");
const CHANGE_COOLDOWN = 50 * 24 * 60 * 60 * 1000;

const RANKS = [
  "Owner",
  "Director",
  "Admin",
  "Sr Moderator",
  "Moderator",
  "Gr Moderator",
  "Helper"
];

const sessions = new Set();
const ownerSessions = new Set();

const users = new Map();
const ranks = new Map();
const bannedUsers = new Set();
const roomMessages = new Map();
const lastMessageTime = new Map();

let profiles = {};

function loadProfiles() {
  try {
    if (fs.existsSync(USERNAME_FILE)) {
      profiles = JSON.parse(fs.readFileSync(USERNAME_FILE, "utf8"));
    }
  } catch (error) {
    console.error("Could not load usernames:", error);
    profiles = {};
  }
}

function saveProfiles() {
  fs.writeFileSync(USERNAME_FILE, JSON.stringify(profiles, null, 2));
}

loadProfiles();

app.use(express.json({ limit: "20kb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/health", (req, res) => {
  res.send("MYTHORIA MEETING is online!");
});

app.get("/admin", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "admin.html"));
});

function validUserId(id) {
  return typeof id === "string" &&
    /^[a-zA-Z0-9_-]{20,80}$/.test(id);
}

function validUsername(name) {
  return typeof name === "string" &&
    /^[a-zA-Z0-9_-]{2,20}$/.test(name);
}

function findUsername(name, exceptUserId = null) {
  return Object.entries(profiles).some(([id, profile]) =>
    id !== exceptUserId &&
    profile.username.toLowerCase() === name.toLowerCase()
  );
}

function rankFor(username) {
  if (!username) return "Helper";
  return ranks.get(username.toLowerCase()) || "Helper";
}

function isAdmin(req, res, next) {
  const token = req.headers.authorization;

  if (!token || !sessions.has(token)) {
    return res.status(401).json({ error: "Admin login required." });
  }

  next();
}

function isOwner(req, res, next) {
  const token = req.headers["x-owner-token"];

  if (!token || !ownerSessions.has(token)) {
    return res.status(403).json({
      error: "Owner authentication required."
    });
  }

  next();
}

function makeToken() {
  return crypto.randomBytes(32).toString("hex");
}

// ADMIN LOGIN
app.post("/api/admin/login", (req, res) => {
  const { password } = req.body;

  if (password !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: "Wrong password." });
  }

  const token = makeToken();
  sessions.add(token);

  res.json({ success: true, token });
});

// OWNER LOGIN
app.post("/api/admin/owner-login", (req, res) => {
  if (!OWNER_PASSWORD) {
    return res.status(503).json({
      error: "Set OWNER_PASSWORD in Render Environment Variables first."
    });
  }

  const { password } = req.body;

  if (password !== OWNER_PASSWORD) {
    return res.status(401).json({ error: "Wrong Owner password." });
  }

  const token = makeToken();
  ownerSessions.add(token);

  res.json({ success: true, token });
});

// CREATE USERNAME
app.post("/api/username/create", (req, res) => {
  const { userId, username } = req.body;

  if (!validUserId(userId) || !validUsername(username)) {
    return res.status(400).json({
      error: "Username must be 2-20 characters."
    });
  }

  if (username.toLowerCase() === "axeone") {
    return res.status(403).json({
      error: "This username is reserved for the Owner."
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

  profiles[userId] = { username, lastChanged: null };

  try {
    saveProfiles();
  } catch {
    delete profiles[userId];
    return res.status(500).json({ error: "Could not save username." });
  }

  res.json({ success: true, username });
});

// CHANGE USERNAME
app.post("/api/username/change", (req, res) => {
  const { userId, username } = req.body;

  if (!validUserId(userId) || !validUsername(username)) {
    return res.status(400).json({ error: "Invalid username." });
  }

  const profile = profiles[userId];

  if (!profile) {
    return res.status(404).json({ error: "Create a username first." });
  }

  if (profile.username.toLowerCase() === "axeone" ||
      username.toLowerCase() === "axeone") {
    return res.status(403).json({
      error: "AxeOne is reserved for the Owner."
    });
  }

  if (findUsername(username, userId)) {
    return res.status(409).json({
      error: "This username is already taken."
    });
  }

  if (profile.lastChanged) {
    const remaining = CHANGE_COOLDOWN -
      (Date.now() - profile.lastChanged);

    if (remaining > 0) {
      const days = Math.ceil(remaining / 86400000);
      return res.status(429).json({
        error: `You can change your username in ${days} days.`,
        daysRemaining: days
      });
    }
  }

  const oldUsername = profile.username;
  profile.username = username;
  profile.lastChanged = Date.now();

  try {
    saveProfiles();
  } catch {
    profile.username = oldUsername;
    return res.status(500).json({ error: "Could not save username." });
  }

  const oldRank = ranks.get(oldUsername.toLowerCase());
  if (oldRank) {
    ranks.delete(oldUsername.toLowerCase());
    ranks.set(username.toLowerCase(), oldRank);
  }

  for (const [socketId, user] of users) {
    if (user.userId === userId) {
      user.username = username;
      io.to(user.room).emit("username-updated", {
        socketId,
        username
      });
    }
  }

  res.json({ success: true, username });
});

// GET USERNAME PROFILE
app.get("/api/username/:userId", (req, res) => {
  const userId = req.params.userId;

  if (!validUserId(userId)) {
    return res.status(400).json({ error: "Invalid user ID." });
  }

  const profile = profiles[userId];

  if (!profile) {
    return res.json({ exists: false });
  }

  const remaining = profile.lastChanged
    ? Math.max(0, CHANGE_COOLDOWN - (Date.now() - profile.lastChanged))
    : 0;

  res.json({
    exists: true,
    username: profile.username,
    canChange: remaining === 0,
    daysRemaining: Math.ceil(remaining / 86400000)
  });
});

// SET OWNER ACCOUNT - OWNER PASSWORD REQUIRED
app.post("/api/admin/set-owner", isAdmin, isOwner, (req, res) => {
  const { userId } = req.body;

  if (!validUserId(userId)) {
    return res.status(400).json({ error: "Invalid user ID." });
  }

  if (findUsername("AxeOne", userId)) {
    return res.status(409).json({
      error: "AxeOne is already assigned to another account."
    });
  }

  const oldProfile = profiles[userId]
    ? { ...profiles[userId] }
    : null;

  profiles[userId] = {
    username: "AxeOne",
    lastChanged: Date.now()
  };

  try {
    saveProfiles();
  } catch {
    if (oldProfile) profiles[userId] = oldProfile;
    else delete profiles[userId];

    return res.status(500).json({
      error: "Could not save Owner account."
    });
  }

  ranks.set("axeone", "Owner");

  for (const [socketId, user] of users) {
    if (user.userId === userId) {
      user.username = "AxeOne";

      io.to(user.room).emit("username-updated", {
        socketId,
        username: "AxeOne"
      });
    }
  }

  res.json({
    success: true,
    username: "AxeOne",
    rank: "Owner"
  });
});

// ADMIN CHANGES USERNAME
app.post("/api/admin/set-username", isAdmin, (req, res) => {
  const { userId, username } = req.body;

  if (!validUserId(userId) || !validUsername(username)) {
    return res.status(400).json({
      error: "Invalid user ID or username."
    });
  }

  if (username.toLowerCase() === "axeone") {
    return res.status(403).json({
      error: "AxeOne is reserved for the Owner."
    });
  }

  const profile = profiles[userId];

  if (!profile) {
    return res.status(404).json({
      error: "User profile not found."
    });
  }

  if (profile.username.toLowerCase() === "axeone") {
    return res.status(403).json({
      error: "Owner username cannot be changed here."
    });
  }

  if (findUsername(username, userId)) {
    return res.status(409).json({
      error: "This username is already taken."
    });
  }

  const oldUsername = profile.username;
  profile.username = username;
  profile.lastChanged = Date.now();

  try {
    saveProfiles();
  } catch {
    profile.username = oldUsername;
    return res.status(500).json({
      error: "Could not save username."
    });
  }

  const oldRank = ranks.get(oldUsername.toLowerCase());
  if (oldRank) {
    ranks.delete(oldUsername.toLowerCase());
    ranks.set(username.toLowerCase(), oldRank);
  }

  for (const [socketId, user] of users) {
    if (user.userId === userId) {
      user.username = username;

      io.to(user.room).emit("username-updated", {
        socketId,
        username
      });
    }
  }

  res.json({ success: true, username });
});

// ADMIN STATS
app.get("/api/admin/stats", isAdmin, (req, res) => {
  const onlineUsers = [];

  for (const [socketId, user] of users) {
    onlineUsers.push({
      socketId,
      username: user.username,
      room: user.room,
      rank: rankFor(user.username)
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

// GET RANK LIST
app.get("/api/admin/ranks", isAdmin, (req, res) => {
  const result = [];

  for (const [username, rank] of ranks) {
    result.push({ username, rank });
  }

  res.json({ ranks: result, availableRanks: RANKS });
});

// CHANGE RANK - OWNER ONLY
app.post("/api/admin/rank", isAdmin, isOwner, (req, res) => {
  const { username, rank } = req.body;

  if (!validUsername(username) || !RANKS.includes(rank)) {
    return res.status(400).json({
      error: "Invalid username or rank."
    });
  }

  if (username.toLowerCase() === "axeone" && rank !== "Owner") {
    return res.status(403).json({
      error: "Owner cannot be demoted."
    });
  }

  if (rank === "Owner" && username.toLowerCase() !== "axeone") {
    return res.status(403).json({
      error: "Owner rank is reserved for AxeOne."
    });
  }

  const profileExists = Object.values(profiles).some(
    profile => profile.username.toLowerCase() === username.toLowerCase()
  );

  const onlineExists = [...users.values()].some(
    user => user.username.toLowerCase() === username.toLowerCase()
  );

  if (!profileExists && !onlineExists) {
    return res.status(404).json({
      error: "User not found. The user must have a profile or be online."
    });
  }

  ranks.set(username.toLowerCase(), rank);

  res.json({ success: true, username, rank });
});

// KICK USER
app.post("/api/admin/disconnect", isAdmin, (req, res) => {
  const { socketId } = req.body;
  const target = io.sockets.sockets.get(socketId);

  if (!target) {
    return res.status(404).json({ error: "User not found." });
  }

  if (users.get(socketId)?.username.toLowerCase() === "axeone") {
    return res.status(403).json({ error: "Cannot kick Owner." });
  }

  target.disconnect(true);
  res.json({ success: true });
});

// BAN USER
app.post("/api/admin/ban", isAdmin, (req, res) => {
  const { username } = req.body;

  if (typeof username !== "string" ||
      username.toLowerCase() === "axeone") {
    return res.status(400).json({ error: "Invalid username." });
  }

  bannedUsers.add(username.toLowerCase());

  for (const [socketId, user] of users) {
    if (user.username.toLowerCase() === username.toLowerCase()) {
      io.sockets.sockets.get(socketId)?.disconnect(true);
    }
  }

  res.json({ success: true });
});

// UNBAN USER
app.post("/api/admin/unban", isAdmin, (req, res) => {
  const { username } = req.body;

  if (typeof username !== "string") {
    return res.status(400).json({ error: "Invalid username." });
  }

  bannedUsers.delete(username.toLowerCase());
  res.json({ success: true });
});

// SOCKET.IO
io.on("connection", (socket) => {
  console.log("User connected:", socket.id);

  socket.on("join-room", (data) => {
    const roomId = typeof data === "string" ? data : data?.roomId;
    const username = typeof data === "string" ? "Guest" : data?.username;
    const userId = typeof data === "object" ? data?.userId : null;

    if (
      typeof roomId !== "string" ||
      !/^[a-zA-Z0-9_-]{1,50}$/.test(roomId) ||
      !validUsername(username)
    ) {
      socket.emit("join-error", "Invalid room or username.");
      return;
    }

    if (bannedUsers.has(username.toLowerCase())) {
      socket.emit("join-error", "You are banned.");
      return;
    }

    if (userId && (
      !validUserId(userId) ||
      profiles[userId]?.username !== username
    )) {
      socket.emit("join-error", "Username does not match your profile.");
      return;
    }

    if (username.toLowerCase() === "axeone") {
      const ownerProfile = Object.values(profiles).some(
        profile => profile.username.toLowerCase() === "axeone"
      );

      if (!ownerProfile) {
        socket.emit("join-error", "Owner account is not registered.");
        return;
      }
    }

    const existingPeers = [];

    for (const [socketId, user] of users) {
      if (user.room === roomId) {
        existingPeers.push({
          id: socketId,
          username: user.username,
          rank: rankFor(user.username)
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
      username,
      rank: rankFor(username)
    });

    socket.to(roomId).emit("user-joined", username);

    console.log(username, "joined room:", roomId);
  });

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
      rank: rankFor(user.username),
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

    socket.emit("chat-history", roomMessages.get(user.room) || []);
  });

  socket.on("peer-offer", ({ target, offer } = {}) => {
    const user = users.get(socket.id);
    if (!user || !users.has(target)) return;
    if (users.get(target).room !== user.room) return;

    io.to(target).emit("peer-offer", { from: socket.id, offer });
  });

  socket.on("peer-answer", ({ target, answer } = {}) => {
    const user = users.get(socket.id);
    if (!user || !users.has(target)) return;
    if (users.get(target).room !== user.room) return;

    io.to(target).emit("peer-answer", { from: socket.id, answer });
  });

  socket.on("peer-ice", ({ target, candidate } = {}) => {
    const user = users.get(socket.id);
    if (!user || !users.has(target)) return;
    if (users.get(target).room !== user.room) return;

    io.to(target).emit("peer-ice", { from: socket.id, candidate });
  });

  socket.on("leave-room", () => {
    const user = users.get(socket.id);
    if (!user) return;

    socket.to(user.room).emit("peer-left", socket.id);
    socket.leave(user.room);
    users.delete(socket.id);
  });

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
