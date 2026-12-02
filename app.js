const contentArea = document.getElementById("pageContent");
const navButtons = document.querySelectorAll("#navbar .nav-btn");

async function loadScreen(filePath, activeButton) {
  if (!filePath) {
    contentArea.innerHTML = `
      <div class="panel">
        <p>No file path specified for this tab.</p>
      </div>
    `;
    return;
  }

  navButtons.forEach((button) => {
    button.classList.toggle("actief", button === activeButton);
  });

  contentArea.innerHTML = `
    <div class="panel">
      <p>Loading...</p>
    </div>
  `;

  try {
    const response = await fetch(filePath);
    if (!response.ok) {
      throw new Error(`Could not load ${filePath} (${response.status})`);
    }

    const html = await response.text();
    contentArea.innerHTML = html;
  } catch (error) {
    contentArea.innerHTML = `
      <div class="panel">
        <h2>Failed to load screen</h2>
        <p>${error.message}</p>
        <p>Check that the file exists and that the app is running via Live Server.</p>
      </div>
    `;
  }
}

navButtons.forEach((button) => {
  button.addEventListener("click", () => {
    loadScreen(button.dataset.pad, button);
  });
});

// Load the first tab on startup
if (navButtons.length > 0) {
  loadScreen(navButtons[1].dataset.pad, navButtons[1]);
}

contentArea.addEventListener("input", (event) => {
  const inputElement = event.target.closest("input");
  if (!inputElement) return;

  // Hier komt straks je echte berekeningslogica op basis van de gewijzigde input
  const autoWarningsField = document.getElementById("autoWarningsField");
  if (autoWarningsField) {
    autoWarningsField.textContent = `Input changed (${inputElement.id || "unnamed"}): All checks bad!`;
  }
});
