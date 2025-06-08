// --- Particle.js Configuration ---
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

// --- Constants ---
const LEVEL_COLORS = {
    1: '#b0b0b0', // Grey
    2: '#81c784', // Green
    3: '#81c784', // Green
    4: '#fff176', // Yellow
    5: '#fff176', // Yellow
    6: '#fff176', // Yellow
    7: '#fff176', // Yellow
    8: '#ffb74d', // Orange
    9: '#ffb74d', // Orange
    10: '#e57373'  // Red
};

const LEVEL_GRADIENTS = {
    1: 'linear-gradient(90deg, #d3d3d3, #a9a9a9)', 2: 'linear-gradient(90deg, #81c784, #4caf50)',
    3: 'linear-gradient(90deg, #81c784, #4caf50)', 4: 'linear-gradient(90deg, #fff176, #fdd835)',
    5: 'linear-gradient(90deg, #fff176, #fdd835)', 6: 'linear-gradient(90deg, #fff176, #fdd835)',
    7: 'linear-gradient(90deg, #fff176, #fdd835)', 8: 'linear-gradient(90deg, #ffb74d, #ffa726)',
    9: 'linear-gradient(90deg, #ffb74d, #ffa726)', 10: 'linear-gradient(90deg, #e57373, #f44336)'
};

const TEAMS = [
    {
        name: "Team Vitality",
        players: [ { name: "ZywOo", nickname: "ZywOo" }, { name: "apEX", nickname: "apEX" }, { name: "flameZ", nickname: "flameZ" }, { name: "mezii", nickname: "mezii" }, { name: "Spinx", nickname: "Spinx" }]
    },
    {
        name: "FaZe Clan",
        players: [ { name: "karrigan", nickname: "karrigan" }, { name: "rain", nickname: "rain" }, { name: "frozen", nickname: "frozen" }, { name: "broky", nickname: "broky" }, { name: "ropz", nickname: "ropz" }]
    },
    {
        name: "Team Spirit",
        players: [ { name: "chopper", nickname: "chopper" }, { name: "magixx", nickname: "magixx" }, { name: "donk", nickname: "donk" }, { name: "zont1x", nickname: "zont1x" }, { name: "sh1ro", nickname: "sh1ro" }]
    },
    {
        name: "MOUZ",
        players: [ { name: "Brollan", nickname: "Brollan" }, { name: "siuhy", nickname: "siuhy" }, { name: "torzsi", nickname: "torzsi" }, { name: "Jimpphat", nickname: "Jimpphat" }, { name: "xertioN", nickname: "xertioN" }]
    },
    {
        name: "Natus Vincere (NAVI)",
        players: [ { name: "Aleksib", nickname: "Aleksib" }, { name: "jL", nickname: "jL" }, { name: "iM", nickname: "iM" }, { name: "b1t", nickname: "b1t" }, { name: "w0nderful", nickname: "w0nderful" }]
    },
    {
        name: "G2 Esports",
        players: [ { name: "NiKo", nickname: "Niko" }, { name: "huNter-", nickname: "huNter-" }, { name: "m0NESY", nickname: "m0NESY-" }, { name: "HooXi", nickname: "HooXi" }, { name: "nexa", nickname: "nexa" }]
    },
    {
        name: "Astralis",
        players: [ { name: "device", nickname: "dev1ce" }, { name: "stavn", nickname: "stavn" }, { name: "jabbi", nickname: "jabbi" }, { name: "Staehr", nickname: "Staehr" }, { name: "br0", nickname: "br0" }]
    },
    {
        name: "Virtus.pro",
        players: [ { name: "FL1T", nickname: "FL1T" }, { name: "fame", nickname: "fame" }, { name: "Jame", nickname: "Jame" }, { name: "n0rb3r7", nickname: "n0rb3r7" }, { name: "electroNic", nickname: "electroNic" }]
    },
    {
        name: "Team Liquid",
        players: [ { name: "NAF", nickname: "NAF" }, { name: "Twistzz", nickname: "Twistzz" }, { name: "YEKINDAR", nickname: "YEKINDAR" }, { name: "skullz", nickname: "skullz" }, { name: "cadiaN", nickname: "cadiaN" }]
    },
    {
        name: "Cloud9",
        players: [ { name: "Ax1Le", nickname: "Ax1Le" }, { name: "Boombl4", nickname: "Boombl4" }, { name: "Perfecto", nickname: "Perfecto" }, { name: "HObbit", nickname: "HObbit" }, { name: "electroNic", nickname: "electroNic" }]
    }
];

// --- DOM Element References ---
const mainHeader = document.getElementById('main-header');
const titleLink = document.querySelector('.hero-title-link');
const searchBox = document.querySelector('.search-box');
const container = document.querySelector('.container');
const output = document.getElementById('output');
const spinnerWrapper = document.getElementById('spinner-wrapper');
const input = document.getElementById('nickname');
const fetchBtn = document.getElementById('fetch-btn');
const featuredPlayersContainer = document.getElementById('featured-players');

let hasShiftedUp = false;

// --- Functions ---
function displayRandomTeam() {
    const randomTeam = TEAMS[Math.floor(Math.random() * TEAMS.length)];
    const textElement = featuredPlayersContainer.querySelector('p');
    const listElement = featuredPlayersContainer.querySelector('ul');

    if (!textElement || !listElement) return;

    textElement.textContent = `Or try one of these players from ${randomTeam.name}:`;
    listElement.innerHTML = '';

    randomTeam.players.forEach(player => {
        const listItem = document.createElement('li');
        const link = document.createElement('a');
        link.href = '#';
        link.dataset.nickname = player.nickname;
        link.textContent = player.name;
        listItem.appendChild(link);
        listElement.appendChild(listItem);
    });
}

function createAvatarWithLevelIcon(avatarUrl, level) {
  const wrapper = document.createElement('div');
  wrapper.className = 'avatar-wrapper';

  const avatar = document.createElement('img');
  avatar.src = avatarUrl || 'https://via.placeholder.com/80';
  avatar.alt = 'Player Avatar';
  avatar.id = 'player-avatar';

  const levelIcon = document.createElement('img');
  levelIcon.src = `static/level${level}.svg`;
  levelIcon.alt = `Level ${level} icon`;
  levelIcon.className = 'level-icon';

  wrapper.appendChild(avatar);
  wrapper.appendChild(levelIcon);

  return wrapper;
}

function createLevelProgressBar(playerElo, playerLevel) {
  const eloRanges = [
    { level: 1, min: 1, max: 500 }, { level: 2, min: 501, max: 750 },
    { level: 3, min: 751, max: 900 }, { level: 4, min: 901, max: 1050 },
    { level: 5, min: 1051, max: 1200 }, { level: 6, min: 1201, max: 1350 },
    { level: 7, min: 1351, max: 1530 }, { level: 8, min: 1531, max: 1750 },
    { level: 9, min: 1751, max: 2000 }, { level: 10, min: 2001, max: Infinity }
  ];

  const section = document.createElement('div');
  section.className = 'progress-section';

  const currentLevelInfo = eloRanges.find(r => r.level === playerLevel);
  if (!currentLevelInfo) return section;

  const VIRTUAL_ELO_FOR_LVL_10 = 150;
  const barStartElo = eloRanges[0].min;
  const barEndElo = eloRanges[9].min + VIRTUAL_ELO_FOR_LVL_10;
  const totalBarSpan = barEndElo - barStartElo;

  let playerProgressPercentage = ((playerElo - barStartElo) / totalBarSpan) * 100;
  playerProgressPercentage = Math.max(0, Math.min(100, playerProgressPercentage));

  let eloToNextText = 'Max Level';
  let nextLevelColor = LEVEL_COLORS[10]; // Default to level 10 color

  if (playerLevel < 10) {
    const nextLevel = playerLevel + 1;
    const eloNeeded = eloRanges[playerLevel].min;
    const eloDiff = eloNeeded - playerElo;
    eloToNextText = eloDiff > 0 ? `${eloDiff} ELO to Level ${nextLevel}` : `You are Level ${playerLevel}`;
    nextLevelColor = LEVEL_COLORS[nextLevel];
  }

  section.innerHTML = `
    <div class="progress-info">
      <span>Level 1</span>
      <span class="elo-to-next">${eloToNextText}</span>
      <span>Level 10</span>
    </div>
    <div class="progress-bar-track">
      <div class="progress-bar-fill"></div>
      <div class="player-elo-marker" title="${playerElo} ELO"></div>
    </div>
    <div class="level-markers"></div>
  `;

  // Apply dynamic colors and progress
  const progressBarFill = section.querySelector('.progress-bar-fill');
  progressBarFill.style.background = LEVEL_GRADIENTS[playerLevel] || 'linear-gradient(90deg, #ec4899, #8b5cf6)';
  
  const eloToNextEl = section.querySelector('.elo-to-next');
  eloToNextEl.style.color = nextLevelColor;

  section.style.setProperty('--progress-width', `${playerProgressPercentage}%`);
  
  // Remainder of the function...
  const progressBarTrack = section.querySelector('.progress-bar-track');
  eloRanges.slice(1).forEach(range => {
    const thresholdPosition = ((range.min - barStartElo) / totalBarSpan) * 100;
    if (thresholdPosition <= 100) {
      const markerLine = document.createElement('div');
      markerLine.className = 'level-threshold-marker';
      markerLine.style.left = `${thresholdPosition}%`;
      progressBarTrack.appendChild(markerLine);
    }
  });

  const markersContainer = section.querySelector('.level-markers');
  eloRanges.forEach(range => {
    const marker = document.createElement('div');
    marker.className = 'level-marker';
    if (range.level === playerLevel) marker.classList.add('active');

    let positionPercentage;
    const segmentStartElo = range.min;
    const segmentEndElo = (range.level < 10) ? range.max : barEndElo;
    const segmentCenterElo = segmentStartElo + (segmentEndElo - segmentStartElo) / 2;
    positionPercentage = ((segmentCenterElo - barStartElo) / totalBarSpan) * 100;
    marker.style.left = `${positionPercentage}%`;

    let rangeText = range.max === Infinity ? `${range.min}+` : `${range.min} - ${range.max}`;
    marker.title = `Level ${range.level}: ${rangeText} ELO`;
    
    if (rangeText.length > 9 && range.max !== Infinity) {
        rangeText = `${range.min} -<br>${range.max}`;
    }

    marker.innerHTML = `
      <img src="static/level${range.level}.svg" class="level-icon-img" alt="Level ${range.level}">
      <div class="level-elo-range">${rangeText}</div>
    `;
    markersContainer.appendChild(marker);
  });

  const observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
          if (entry.isIntersecting) {
              section.classList.add('is-visible');
              observer.unobserve(entry.target);
          }
      });
  }, { threshold: 0.5 });

  observer.observe(section);
  
  return section;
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

  if (featuredPlayersContainer) {
    featuredPlayersContainer.style.display = 'block';
  }
}

function showErrorMessage(message) {
  const errorMessageDiv = document.getElementById('error-message');
  errorMessageDiv.textContent = message;
}

async function fetchStats() {
  const nickname = input.value.trim();
  document.getElementById('error-message').textContent = '';
  if (!nickname) return;

  showButtonSpinner();
  if (featuredPlayersContainer) {
    featuredPlayersContainer.style.display = 'none';
  }
  output.textContent = '';
  output.style.display = 'none';

  try {
    const response = await fetch(`http://127.0.0.1:8000/stats/${encodeURIComponent(nickname)}`);
    if (!response.ok) {
      let errorMsg = `Error: Player not found or API is unavailable.`;
      try {
        const errData = await response.json();
        if (errData.detail) errorMsg = `Error: ${errData.detail}`;
      } catch {}
      throw new Error(errorMsg);
    }

    const data = await response.json();

    if (!hasShiftedUp) {
      mainHeader.appendChild(titleLink);
      mainHeader.appendChild(searchBox);
      mainHeader.classList.remove('hidden');
      document.body.classList.add('results-shown');
      hasShiftedUp = true;
    }

    input.placeholder = nickname;
    input.value = '';

    output.classList.remove('loading', 'error');
    output.style.display = 'flex';
    output.innerHTML = '';

    const mainStatsWrapper = document.createElement('div');
    mainStatsWrapper.className = 'main-stats-wrapper';

    const levelNum = Number(data["Level in cs2"]) || 0;
    const avatarWithLevel = createAvatarWithLevelIcon(data.avatar, levelNum);

    const info = document.createElement('div');
    info.id = 'player-info';

    const nameElo = document.createElement('div');
    nameElo.className = 'name-elo-container';

    const leftGroup = document.createElement('div');
    leftGroup.className = 'name-flag-group';
    
    const flagImg = document.createElement('img');
    flagImg.src = `static/flags/${data.country.toLowerCase()}.png`;
    flagImg.alt = `${data.country} flag`;
    flagImg.className = 'flag-img';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'player-nickname';
    nameSpan.textContent = data.nickname;

    leftGroup.appendChild(flagImg);
    leftGroup.appendChild(nameSpan);
    
    const faceitLink = document.createElement('a');
    faceitLink.href = `https://www.faceit.com/en/players/${data.nickname}`;
    faceitLink.target = '_blank';
    faceitLink.rel = 'noopener noreferrer';
    faceitLink.className = 'faceit-link';
    faceitLink.title = 'View on Faceit';
    faceitLink.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path d="M10 6V8H5V19H16V14H18V19C18 20.1046 17.1046 21 16 21H5C3.89543 21 3 20.1046 3 19V8C3 6.89543 3.89543 6 5 6H10ZM17.5858 3L23 8.41421V11H21V9.41421L19.7071 8.12132L13.5 14.3284L12.0858 12.9142L18.2929 6.70711L17 5.41421V7H15V3H17.5858Z"></path></svg>`;
    leftGroup.appendChild(faceitLink);

    const eloSpan = document.createElement('span');
    const playerElo = data["Faceit Elo cs2"];
    eloSpan.className = 'player-elo';
    eloSpan.textContent = `${playerElo} ELO`;
    
    // Suggestion 4: Colorize ELO based on level
    eloSpan.style.color = LEVEL_COLORS[levelNum] || '#aaa';
    eloSpan.style.fontWeight = '700';


    nameElo.appendChild(leftGroup);
    nameElo.appendChild(eloSpan);

    const kd = parseFloat((data["K/D Ratio"] || '0').toString().trim());
    const hs = parseFloat((data["Headshots %"] || '0').toString().replace('%', '').trim());
    const winrate = parseFloat((data["Win Rate %"] || '0').toString().replace('%', '').trim());

    const statsContainer = document.createElement('div');
    statsContainer.className = 'stats-container';

    const categories = [
      { title: 'K/D', value: isNaN(kd) ? 'N/A' : kd.toFixed(2) },
      { title: 'HS%', value: isNaN(hs) ? 'N/A' : hs.toFixed(0) + '%' },
      { title: 'Win Rate', value: isNaN(winrate) ? 'N/A' : winrate.toFixed(0) + '%' }
    ];

    categories.forEach((stat, index) => {
      const item = document.createElement('div');
      item.className = 'stat-item';

      const titleEl = document.createElement('div');
      titleEl.className = 'stat-title';
      const icon = document.createElement('img');
      icon.src = index === 0 ? 'static/crosshair.png' : index === 1 ? 'static/headshot.png' : 'static/trophy2.png';
      icon.alt = stat.title;
      icon.className = 'stat-icon';
      titleEl.appendChild(icon);
      titleEl.appendChild(document.createTextNode(stat.title));

      const valueEl = document.createElement('div');
      valueEl.className = 'stat-value';
      valueEl.textContent = stat.value;

      item.appendChild(titleEl);
      item.appendChild(valueEl);
      statsContainer.appendChild(item);
    });
    
    info.appendChild(nameElo);
    info.appendChild(statsContainer);

    mainStatsWrapper.appendChild(avatarWithLevel);
    mainStatsWrapper.appendChild(info);
    
    const progressBarSection = createLevelProgressBar(playerElo, levelNum);

    output.appendChild(mainStatsWrapper);
    output.appendChild(progressBarSection);

  } catch (err) {
    clearOutputAndKeepShift();
    showErrorMessage(err.message);
  } finally {
    hideButtonSpinner();
  }
}

// --- Event Listeners & Initial Setup ---
document.addEventListener('DOMContentLoaded', () => {
    displayRandomTeam();
});

fetchBtn.addEventListener('click', fetchStats);
input.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    fetchStats();
  }
});

featuredPlayersContainer.addEventListener('click', (event) => {
    if (event.target.tagName === 'A' && event.target.dataset.nickname) {
        event.preventDefault();
        input.value = event.target.dataset.nickname;
        fetchStats();
    }
});
