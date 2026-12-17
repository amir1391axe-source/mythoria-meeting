
const socket = io();

const roomInput = document.getElementById("roomCode");
const joinBtn = document.getElementById("joinBtn");
const createBtn = document.getElementById("createBtn");
const message = document.getElementById("message");

function createRoomCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

function joinRoom(code) {
  if (!code) {
    message.textContent = "Please enter a meeting code.";
    return;
  }

  window.location.href = "/meeting.html?room=" + encodeURIComponent(code);
}

createBtn.addEventListener("click", () => {
  const code = createRoomCode();
  joinRoom(code);
});

joinBtn.addEventListener("click", () => {
  const code = roomInput.value.trim();
  joinRoom(code);
});

roomInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    joinRoom(roomInput.value.trim());
  }
});

socket.on("connect", () => {
  console.log("MYTHORIA MEETING connected!");
});
