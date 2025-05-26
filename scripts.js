tsParticles.load("tsparticles", {
  fullScreen: { enable: true, zIndex: 0 },
  particles: {
    number: { value: 80, density: { enable: true, area: 800 } },
    color: { value: "#ffffff" },
    shape: { type: "circle" },
    opacity: { value: 0.3 },
    size: { value: 2, random: { enable: true, minimumValue: 1 } },
    links: {
      enable: true,
      distance: 120,
      color: "#ffffff",
      opacity: 0.2,
      width: 1,
    },
    move: {
      enable: true,
      speed: 1,
      direction: "none",
      random: false,
      straight: false,
      outModes: { default: "out" },
      attract: { enable: false }
    }
  },
  detectRetina: true,
  background: {
    color: "transparent"
  }
});

const titleLink = document.querySelector('.hero-title-link');
const container = document.querySelector('.container');
const output = document.getElementById('output');
const spinnerWrapper = document.getElementById('spinner-wrapper');
const input = document.getElementById('nickname');

document.getElementById('fetch-btn').addEventListener('click', fetchStats);
input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    fetchStats();
  }
});

async function fetchStats() {
  const nickname = input.value.trim();
  output.style.display = 'none';
  output.textContent = '';
  output.classList.remove('error', 'loading');
  spinnerWrapper.style.display = 'none';
  spinnerWrapper.setAttribute('aria-busy', 'false');
  output.style.flexDirection = ''; // reset flex-direction if needed

  if (!nickname) {
    output.textContent = 'Please enter a nickname.';
    output.classList.add('error');
    output.style.display = 'block';
    titleLink.classList.remove('floating');
    container.classList.remove('shift-up');
    return;
  }

  spinnerWrapper.style.display = 'block';
  spinnerWrapper.setAttribute('aria-busy', 'true');
  output.classList.add('loading');
  output.textContent = '';

  try {
    const response = await fetch(`http://127.0.0.1:8000/stats/${encodeURIComponent(nickname)}`);

    if (!response.ok) {
      let errorMsg = `Error fetching stats: ${response.statusText}`;
      try {
        const errData = await response.json();
        if (errData.detail) errorMsg = `Error: ${errData.detail}`;
      } catch {}
      throw new Error(errorMsg);
    }

    const data = await response.json();

    titleLink.classList.add('floating');
    container.classList.add('shift-up');

    input.placeholder = nickname;
    input.value = '';

    spinnerWrapper.style.display = 'none';
    spinnerWrapper.setAttribute('aria-busy', 'false');

    output.classList.remove('loading');
    output.style.display = 'flex';
    output.style.flexDirection = 'column';
    output.style.alignItems = 'center';
    output.textContent = '';

    const avatar = document.createElement('img');
    avatar.src = data.avatar || 'https://via.placeholder.com/80';
    avatar.alt = `${data.nickname}'s avatar`;
    avatar.style.width = '80px';
    avatar.style.height = '80px';
    avatar.style.borderRadius = '12px';
    avatar.style.marginTop = '10px';
    avatar.style.marginBottom = '10px';

    const playerInfo = document.createElement('div');
    playerInfo.style.color = '#ddd';
    playerInfo.style.fontSize = '1.2rem';
    playerInfo.style.fontWeight = '700';
    playerInfo.style.marginBottom = '0';
    playerInfo.style.textAlign = 'center';
    playerInfo.innerHTML = `<p>${data.nickname}</p>`;

    output.appendChild(playerInfo);
    output.appendChild(avatar);

  } catch (err) {
    spinnerWrapper.style.display = 'none';
    spinnerWrapper.setAttribute('aria-busy', 'false');

    output.classList.remove('loading');
    output.textContent = err.message;
    output.classList.add('error');
    output.style.display = 'block';

    titleLink.classList.remove('floating');
    container.classList.remove('shift-up');
  }
}
