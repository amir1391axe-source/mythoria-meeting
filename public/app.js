
const createBtn = document.getElementById("createBtn");
const joinBtn = document.getElementById("joinBtn");
const roomInput = document.getElementById("roomCode");
const message = document.getElementById("message");

function createRoomCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

function getUsername() {
  const saved = localStorage.getItem("mythoria_username");

  if (saved) return saved;

  const username = "Guest" + Math.floor(1000 + Math.random() * 9000);
  localStorage.setItem("mythoria_username", username);

  return username;
}

function openMeeting(roomCode) {
  const username = getUsername();

  window.location.href =
    `/meeting.html?room=${encodeURIComponent(roomCode)}&username=${encodeURIComponent(username)}`;
}

createBtn.addEventListener("click", () => {
  const roomCode = createRoomCode();
  openMeeting(roomCode);
});

joinBtn.addEventListener("click", () => {
  const roomCode = roomInput.value.trim().toUpperCase();

  if (!roomCode) {
    message.textContent = "Please enter a meeting code.";
    return;
  }

  message.textContent = "";
  openMeeting(roomCode);
});

roomInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    joinBtn.click();
  }
});
