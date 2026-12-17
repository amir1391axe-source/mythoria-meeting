
const express = require("express");
const http = require("http");
const crypto = require("crypto");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

const sessions = new Set();
const users = new Map();
const ranks = new Map();
const bannedUsers = new Set();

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

// Admin login
app.post("/api/admin/login", (req, res) => {
  const { password } = req.body;

  if (!ADMIN_PASSWORD) {
    return res.status(503).json({
      error: "ADMIN_PASSWORD is not configured on Render"
    });
  }

  if (
    typeof password !== "string" ||
    password.length > 200 ||
    password !== ADMIN_PASSWORD
  ) {
    return res.status(401).json({ error: "Wrong password" });
  }

  const token = crypto.randomBytes(32).toString("hex");
  sessions.add(token);

  res.json({
    success: true,
    token,
    owner: "AxeOne"
  });
});

// Online users and rooms
app.get("/api/admin/stats", isAdmin, (req, res) => {
  const roomList = [];

  for (const [roomId, socketIds] of io.sockets.adapter.rooms) {
    if (!io.sockets.sockets.has(roomId)) {
      roomList.push({
        name: roomId,
        users: socketIds.size
      });
    }
  }

  const onlineUsers = [];

  for (const [socketId, user] of users) {
    onlineUsers.push({
      socketId,
      username: user.username,
      room: user.room || "Not in a room",
      rank: ranks.get(user.username) || "Helper"
    });
  }

  res.json({
    owner: "AxeOne",
    online: onlineUsers.length,
    users: onlineUsers,
    rooms: roomList
  });
});

// Change user rank
app.post("/api/admin/rank", isAdmin, (req, res) => {
  const { username, rank } = req.body;

  if (
    typeof username !== "string" ||
    typeof rank !== "string" ||
    !RANKS.includes(rank)
  ) {
    return res.status(400).json({ error: "Invalid username or rank" });
  }

  if (username.toLowerCase() === "axeone" && rank !== "Owner") {
    return res.status(403).json({ error: "Owner rank is protected" });
  }

  if (rank === "Owner" && username !== "AxeOne") {
    return res.status(403).json({ error: "Owner rank is reserved" });
  }

  ranks.set(username, rank);

  res.json({ success: true });
});

// Disconnect user
app.post("/api/admin/disconnect", isAdmin, (req, res) => {
  const { socketId } = req.body;
  const target = io.sockets.sockets.get(socketId);

  if (!target) {
    return res.status(404).json({ error: "User not found" });
  }

  target.disconnect(true);
  res.json({ success: true });
});

// Ban user by username
app.post("/api/admin/ban", isAdmin, (req, res) => {
  const { username } = req.body;

  if (
    typeof username !== "string" ||
    !username.trim() ||
    username.toLowerCase() === "axeone"
  ) {
    return res.status(400).json({ error: "Invalid username" });
  }

  const name = username.trim().toLowerCase();
  bannedUsers.add(name);

  for (const [socketId, user] of users) {
    if (user.username.toLowerCase() === name) {
      const target = io.sockets.sockets.get(socketId);
      if (target) target.disconnect(true);
    }
  }

  res.json({ success: true });
});

// Unban user
app.post("/api/admin/unban", isAdmin, (req, res) => {
  const { username } = req.body;

  if (typeof username !== "string" || !username.trim()) {
    return res.status(400).json({ error: "Invalid username" });
  }

  bannedUsers.delete(username.trim().toLowerCase());
  res.json({ success: true });
});

io.on("connection", (socket) => {
  console.log("User connected:", socket.id);

  socket.on("join-room", (data) => {
    let roomId;
    let username;

    // Supports old clients and new clients
    if (typeof data === "string") {
      roomId = data;
      username = "Guest-" + socket.id.slice(0, 5);
    } else if (data && typeof data === "object") {
      roomId = data.roomId;
      username = data.username;
    }

    if (
      typeof roomId !== "string" ||
      !/^[a-zA-Z0-9_-]{1,50}$/.test(roomId)
    ) return;

    if (
      typeof username !== "string" ||
      !/^[a-zA-Z0-9_-]{2,20}$/.test(username)
    ) return;

    username = username.trim();

    if (bannedUsers.has(username.toLowerCase())) {
      socket.emit("join-error", "You are banned from MYTHORIA MEETING.");
      return;
    }

    // One active identity per socket
    if (users.has(socket.id)) {
      const previous = users.get(socket.id);
      if (previous.room) socket.leave(previous.room);
    }

    users.set(socket.id, {
      username,
      room: roomId
    });

    if (!ranks.has(username)) {
      ranks.set(username, "Helper");
    }

    socket.join(roomId);

    socket.to(roomId).emit("user-joined", {
      socketId: socket.id,
      username
    });

    console.log(username + " joined room " + roomId);
  });

  socket.on("disconnect", () => {
    const user = users.get(socket.id);

    if (user) {
      console.log("User disconnected:", user.username);
      users.delete(socket.id);
    } else {
      console.log("User disconnected:", socket.id);
    }
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`MYTHORIA MEETING running on port ${PORT}`);
});
