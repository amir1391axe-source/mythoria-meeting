
const createBtn = document.getElementById("createBtn");
const joinBtn = document.getElementById("joinBtn");
const roomInput = document.getElementById("roomCode");
const message = document.getElementById("message");

const usernameInput = document.getElementById("usernameInput");
const usernameBtn = document.getElementById("usernameBtn");
const usernameStatus = document.getElementById("usernameStatus");
const currentUsername = document.getElementById("currentUsername");
const usernameCooldown = document.getElementById("usernameCooldown");

const USER_ID_KEY = "mythoria_user_id";
const USERNAME_KEY = "mythoria_username";

let userId = localStorage.getItem(USER_ID_KEY);

if (!userId) {
  userId = crypto.randomUUID();
  localStorage.setItem(USER_ID_KEY, userId);
}

let profileExists = false;
let profileLoaded = false;

function setStatus(text, error = false) {
  usernameStatus.textContent = text;
  usernameStatus.style.color = error ? "#ff647c" : "#00d9ff";
}

async function apiRequest(url, data) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(data)
  });

  const result = await response.json();

  if (!response.ok) {
    throw new Error(result.error || "Something went wrong.");
  }

  return result;
}

async function loadUsername() {
  try {
    const response = await fetch(
      "/api/username/" + encodeURIComponent(userId)
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Could not load username.");
    }

    profileExists = data.exists;

    if (data.exists) {
      localStorage.setItem(USERNAME_KEY, data.username);
      currentUsername.textContent = data.username;
      usernameInput.value = data.username;

      usernameBtn.textContent = data.canChange
        ? "CHANGE USERNAME"
        : "USERNAME LOCKED";

      usernameBtn.disabled = !data.canChange;

      usernameCooldown.textContent = data.canChange
        ? "You can change your username now."
        : `You can change your username in ${data.daysRemaining} days.`;

      setStatus("Your username is ready.");
    } else {
      localStorage.removeItem(USERNAME_KEY);
      currentUsername.textContent = "Not set";
      usernameBtn.textContent = "CREATE USERNAME";
      usernameBtn.disabled = false;
      usernameCooldown.textContent =
        "You can change your username 50 days after creating it.";
      setStatus("Choose your MYTHORIA username.");
    }

    profileLoaded = true;

  } catch (error) {
    console.error(error);
    setStatus(error.message, true);
    usernameBtn.disabled = true;
  }
}

usernameBtn.addEventListener("click", async () => {
  if (!profileLoaded) {
    setStatus("Please wait. Loading your profile...");
    return;
  }

  const username = usernameInput.value.trim();

  if (!/^[a-zA-Z0-9_-]{2,20}$/.test(username)) {
    setStatus(
      "Use 2-20 characters: English letters, numbers, _ or -.",
      true
    );
    return;
  }

  if (username.toLowerCase() === "axeone") {
    setStatus("This username is reserved.", true);
    return;
  }

  if (
    profileExists &&
    username.toLowerCase() ===
      currentUsername.textContent.toLowerCase()
  ) {
    setStatus("This is already your username.", true);
    return;
  }

  usernameBtn.disabled = true;
  setStatus("Saving your username...");

  try {
    const endpoint = profileExists
      ? "/api/username/change"
      : "/api/username/create";

    const result = await apiRequest(endpoint, {
      userId,
      username
    });

    localStorage.setItem(USERNAME_KEY, result.username);
    currentUsername.textContent = result.username;

    setStatus("Username saved successfully!");

    await loadUsername();

  } catch (error) {
    setStatus(error.message, true);

    if (error.message.includes("days")) {
      await loadUsername();
    } else {
      usernameBtn.disabled = false;
    }
  }
});

function getUsername() {
  return localStorage.getItem(USERNAME_KEY);
}

function openMeeting(roomCode) {
  const username = getUsername();

  if (!username) {
    setStatus("Create your username before joining a meeting.", true);
    usernameInput.focus();
    return;
  }

  window.location.href =
    `/meeting.html?room=${encodeURIComponent(roomCode)}&username=${encodeURIComponent(username)}`;
}

function createRoomCode() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

createBtn.addEventListener("click", () => {
  openMeeting(createRoomCode());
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

roomInput.addEventListener("keydown", event => {
  if (event.key === "Enter") {
    joinBtn.click();
  }
});

loadUsername();
