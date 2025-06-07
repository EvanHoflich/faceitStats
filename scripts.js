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

function showErrorMessage(message) {
  let errorMsg = document.getElementById('temp-error');
  if (!errorMsg) {
    errorMsg = document.createElement('div');
    errorMsg.id = 'temp-error';
    errorMsg.style.position = 'absolute';
    errorMsg.style.zIndex = '999';
    errorMsg.style.backgroundColor = '#ff4d4f';
    errorMsg.style.color = 'white';
    errorMsg.style.padding = '6px 12px';
    errorMsg.style.borderRadius = '4px';
    errorMsg.style.fontWeight = '500';
    errorMsg.style.fontSize = '14px';
    errorMsg.style.whiteSpace = 'nowrap';
    document.body.appendChild(errorMsg);
  }

  errorMsg.textContent = message;

  const inputRect = input.getBoundingClientRect();
  errorMsg.style.left = `${inputRect.left + window.scrollX + input.offsetWidth / 2 - errorMsg.offsetWidth / 2}px`;
  errorMsg.style.top = `${inputRect.bottom + window.scrollY + 8}px`;

  errorMsg.style.display = 'block';
  setTimeout(() => {
    errorMsg.remove();
  }, 2000);
}

async function fetchStats() {
  const nickname = input.value.trim();

  const tempError = document.getElementById('temp-error');
  if (tempError) tempError.remove();

  if (!nickname) {
    clearOutputAndKeepShift();
    showErrorMessage('Please enter a nickname.');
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
    info.style.marginTop = '0px';
    info.style.color = '#ddd';

    const nameElo = document.createElement('div');
    nameElo.style.display = 'flex';
    nameElo.style.alignItems = 'center';
    nameElo.style.justifyContent = 'space-between';
    nameElo.style.width = '250px';
    nameElo.style.margin = '0';
    nameElo.style.fontWeight = '700';
    nameElo.style.fontSize = '1.2rem';
    nameElo.style.color = '#fff';
    nameElo.style.paddingRight = '10px';

    const leftGroup = document.createElement('div');
    leftGroup.style.display = 'flex';
    leftGroup.style.alignItems = 'center';
    leftGroup.style.width = '170px';
    leftGroup.style.overflow = 'hidden';
    leftGroup.style.textOverflow = 'ellipsis';
    leftGroup.style.whiteSpace = 'nowrap';

    const flagImg = document.createElement('img');
    flagImg.src = `static/flags/${data.country.toLowerCase()}.png`;
    flagImg.alt = `${data.country} flag`;
    flagImg.style.width = '30px';
    flagImg.style.height = '21px';
    flagImg.style.marginRight = '8px';
    flagImg.style.borderRadius = '2px';

    const nameSpan = document.createElement('span');
    nameSpan.textContent = data.nickname;

    leftGroup.appendChild(flagImg);
    leftGroup.appendChild(nameSpan);

    const eloSpan = document.createElement('span');
    eloSpan.textContent = `${data["Faceit Elo cs2"]} ELO`;
    eloSpan.style.fontWeight = '400';
    eloSpan.style.fontSize = '1rem';
    eloSpan.style.color = '#aaa';
    eloSpan.style.whiteSpace = 'nowrap';

    nameElo.appendChild(leftGroup);
    nameElo.appendChild(eloSpan);

    const kd = parseFloat((data["K/D Ratio"] || '0').toString().trim());
    const hs = parseFloat((data["Headshots %"] || '0').toString().replace('%', '').trim());
    const winrate = parseFloat((data["Win Rate %"] || '0').toString().replace('%', '').trim());

    const statsContainer = document.createElement('div');
    statsContainer.style.display = 'flex';
    statsContainer.style.flexDirection = 'column';
    statsContainer.style.marginLeft = '-20px';
    statsContainer.style.marginTop = '20px';

    const statTitles = document.createElement('div');
    statTitles.style.display = 'flex';
    statTitles.style.justifyContent = 'flex-start';
    statTitles.style.gap = '0px';
    statTitles.style.color = '#aaa';
    statTitles.style.fontWeight = '600';

    const statValues = document.createElement('div');
    statValues.style.display = 'flex';
    statValues.style.justifyContent = 'flex-start';
    statValues.style.gap = '0px';
    statValues.style.color = '#aaa';
    statValues.style.fontWeight = '400';

    const categories = [
      { title: 'K/D', value: isNaN(kd) ? 'N/A' : kd.toFixed(2) },
      { title: 'HS', value: isNaN(hs) ? 'N/A' : hs.toFixed(0) + '%' },
      { title: 'Win Rate', value: isNaN(winrate) ? 'N/A' : winrate.toFixed(0) + '%' }
    ];

    categories.forEach((stat) => {
      const titleEl = document.createElement('div');
      titleEl.style.display = 'flex';
      titleEl.style.alignItems = 'center';
      titleEl.style.justifyContent = 'center';
      titleEl.style.gap = '4px';

      if (stat.title === 'K/D') {
        titleEl.style.width = '80px';
        const icon = document.createElement('img');
        icon.src = 'static/crosshair.png';
        icon.alt = 'K/D';
        icon.style.width = '16px';
        icon.style.height = '16px';
        titleEl.appendChild(icon);
      }

      if (stat.title === 'HS') {
        titleEl.style.width = '80px';
        const icon = document.createElement('img');
        icon.src = 'static/headshot.png';
        icon.alt = 'HS';
        icon.style.width = '20px';
        icon.style.height = '20px';
        titleEl.appendChild(icon);
      }

      if (stat.title === 'Win Rate') {
        titleEl.style.width = '110px';
        const icon = document.createElement('img');
        icon.src = 'static/trophy2.png';
        icon.alt = 'Win Rate';
        icon.style.width = '20px';
        icon.style.height = '20px';
        titleEl.appendChild(icon);
        titleEl.style.marginLeft = '5px';
      }

      const titleText = document.createElement('span');
      titleText.textContent = stat.title;
      titleEl.appendChild(titleText);

      const valueEl = document.createElement('div');
      valueEl.textContent = stat.value;
      valueEl.style.textAlign = 'center';

      if (stat.title === 'K/D' || stat.title === 'HS') {
        valueEl.style.width = '80px';
      }

      if (stat.title === 'Win Rate') {
        valueEl.style.width = '110px';
        valueEl.style.marginLeft = '10px';
      }

      statTitles.appendChild(titleEl);
      statValues.appendChild(valueEl);
    });

    statsContainer.appendChild(statTitles);
    statsContainer.appendChild(statValues);

    info.appendChild(nameElo);
    info.appendChild(statsContainer);

    output.appendChild(avatarWithLevel);
    output.appendChild(info);

  } catch (err) {
    clearOutputAndKeepShift();
    showErrorMessage(err.message);
    if (!hasShiftedUp) {
      titleLink.classList.remove('floating');
      container.classList.remove('shift-up');
    }
  } finally {
    hideButtonSpinner();
  }
}
