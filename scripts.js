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
const fetchBtn = document.getElementById('fetch-btn');

let hasShiftedUp = false;

fetchBtn.addEventListener('click', fetchStats);
input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    fetchStats();
  }
});

function createAvatarWithLevelIcon(avatarUrl, level) {
  const wrapper = document.createElement('div');
  wrapper.className = 'avatar-wrapper';

  const avatar = document.createElement('img');
  avatar.src = avatarUrl || 'https://via.placeholder.com/80';
  avatar.alt = 'Player Avatar';
  avatar.id = 'player-avatar';
  avatar.style.width = '90px';
  avatar.style.height = '90px';


  const levelIcon = document.createElement('img');
  levelIcon.src = `static/level${level}.svg`;
  levelIcon.alt = `Level ${level} icon`;
  levelIcon.className = 'level-icon';

  wrapper.appendChild(avatar);
  wrapper.appendChild(levelIcon);

  return wrapper;
}

function showButtonSpinner() {
  fetchBtn.disabled = true;
  fetchBtn.dataset.originalText = fetchBtn.textContent;
  fetchBtn.innerHTML = `<span class="button-spinner" aria-label="Loading"></span>`;
}

function hideButtonSpinner() {
  fetchBtn.disabled = false;
  fetchBtn.textContent = fetchBtn.dataset.originalText || "Search";
}

function clearOutputAndKeepShift() {
  output.textContent = '';
  output.style.display = 'none';
  output.classList.remove('error', 'loading');
  spinnerWrapper.style.display = 'none';
  spinnerWrapper.setAttribute('aria-busy', 'false');
  output.style.flexDirection = '';
}

async function fetchStats() {
  const nickname = input.value.trim();

  if (!nickname) {
    clearOutputAndKeepShift();
    output.textContent = 'Please enter a nickname.';
    output.classList.add('error');
    output.style.display = 'block';
    if (!hasShiftedUp) {
      titleLink.classList.remove('floating');
      container.classList.remove('shift-up');
    }
    return;
  }

  showButtonSpinner();

  output.classList.add('loading');
  output.textContent = '';
  output.style.display = 'none';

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
    console.log(data);

    if (!hasShiftedUp) {
      titleLink.classList.add('floating');
      container.classList.add('shift-up');
      hasShiftedUp = true;
    }

    input.placeholder = nickname;
    input.value = '';

    output.classList.remove('loading', 'error');
    output.style.display = 'flex';
    output.style.minWidth = '350px';
    output.style.minHeight = '100px';
    output.style.flexDirection = 'row';
    output.style.alignItems = 'center';
    output.style.justifyContent = 'flex-start';
    output.textContent = '';

    const levelNum = Number(data["Level in cs2"]) || 0;
    const avatarWithLevel = createAvatarWithLevelIcon(data.avatar, levelNum);

    const info = document.createElement('div');
    info.style.display = 'flex';
    info.style.flexDirection = 'column';
    info.style.justifyContent = 'flex-start';
    info.style.marginLeft = '16px';
    info.style.marginTop = '-6px';
    info.style.color = '#ddd';

    const nameElo = document.createElement('p');
    nameElo.style.margin = '0';
    nameElo.style.fontWeight = '700';
    nameElo.style.fontSize = '1.2rem';
    nameElo.style.color = '#fff';

    const flagImg = document.createElement('img');
    flagImg.src = `static/flags/${data.country.toLowerCase()}.png`;
    flagImg.alt = `${data.country} flag`;
    flagImg.style.width = '30px';
    flagImg.style.height = '21px';
    flagImg.style.marginRight = '8px';
    flagImg.style.verticalAlign = 'middle';
    flagImg.style.borderRadius = '2px';

    const nameSpan = document.createElement('span');
    nameSpan.textContent = data.nickname;

    const eloSpan = document.createElement('span');
    eloSpan.textContent = `   ${data["Faceit Elo cs2"]} ELO`;
    eloSpan.style.fontWeight = '400';
    eloSpan.style.fontSize = '1rem';
    eloSpan.style.color = '#aaa';
    eloSpan.style.marginLeft = '4px';

    nameElo.appendChild(flagImg);
    nameElo.appendChild(nameSpan);
    nameElo.appendChild(eloSpan);

    const kd = parseFloat((data["K/D Ratio"] || '0').toString().trim());
    const hs = parseFloat((data["Headshots %"] || '0').toString().replace('%', '').trim());
    const winrate = parseFloat((data["Win Rate %"] || '0').toString().replace('%', '').trim());

    const statsContainer = document.createElement('div');
    statsContainer.style.display = 'flex';
    statsContainer.style.flexDirection = 'column';
    statsContainer.style.marginLeft = '00px';
    statsContainer.style.marginTop = '10px'; // increase/decrease as needed

    const kdEl = document.createElement('p');
    kdEl.innerHTML = `<strong>K/D:</strong>&nbsp;&nbsp;${isNaN(kd) ? 'N/A' : kd.toFixed(2)}`;
    kdEl.style.margin = '4px 8px 0 0';
    kdEl.style.color = '#ccc';

    const hsEl = document.createElement('p');
    hsEl.innerHTML = `<strong>HS%:</strong>&nbsp;&nbsp;${isNaN(hs) ? 'N/A' : hs.toFixed(0)}%`;
    hsEl.style.margin = '4px 8px 0 0';
    hsEl.style.color = '#ccc';

    const winrateEl = document.createElement('p');
    winrateEl.innerHTML = `<strong>Win Rate:</strong>&nbsp;&nbsp;${isNaN(winrate) ? 'N/A' : winrate.toFixed(0)}%`;
    winrateEl.style.margin = '4px 8px 0 0';
    winrateEl.style.color = '#ccc';


    statsContainer.appendChild(kdEl);
    statsContainer.appendChild(hsEl);
    statsContainer.appendChild(winrateEl);

    info.appendChild(nameElo);
    info.appendChild(statsContainer);

    output.appendChild(avatarWithLevel);
    output.appendChild(info);

  } catch (err) {
    output.classList.remove('loading');
    output.textContent = err.message;
    output.classList.add('error');
    output.style.display = 'block';

    if (!hasShiftedUp) {
      titleLink.classList.remove('floating');
      container.classList.remove('shift-up');
    }
  } finally {
    hideButtonSpinner();
  }
}
