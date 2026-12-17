
const socket = io();

const usernameInput = document.getElementById("username");
const roomInput = document.getElementById("roomCode");
const joinBtn = document.getElementById("joinBtn");
const createBtn = document.getElementById("createBtn");
const message = document.getElementById("message");

function joinRoom(code) {
  const username = usernameInput.value.trim();

  if (!username) {
    message.textContent = "Please enter your username.";
    return;
  }

  if (!code) {
    message.textContent = "Please enter a meeting code.";
    return;
  }

  const params = new URLSearchParams({
    room: code,
    username: username
  });

  window.location.href = "/meeting.html?" + params.toString();
}

function createRoomCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

createBtn.addEventListener("click", () => {
  joinRoom(createRoomCode());
});

joinBtn.addEventListener("click", () => {
  joinRoom(roomInput.value.trim());
});

roomInput.addEventListener("keydown", event => {
  if (event.key === "Enter") {
    joinRoom(roomInput.value.trim());
  }
});

socket.on("connect", () => {
  console.log("MYTHORIA MEETING connected!");
});
