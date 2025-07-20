document.addEventListener('DOMContentLoaded', () => {
    const originalTitle = document.title;
    
    // --- Leaderboard Cache ---
    let leaderboardCache = null;
    const leaderboardCachePromise = fetch('data/leaderboard_cache.json')
        .then(response => {
            if (!response.ok) {
                throw new Error('Network response was not ok for leaderboard_cache.json');
            }
            return response.json();
        })
        .then(data => {
            leaderboardCache = data;
            console.log("Leaderboard cache successfully loaded.");
            return data;
        })
        .catch(error => {
            console.error("Failed to load leaderboard cache:", error);
            leaderboardCache = {}; // In case of error, prevent site from breaking
            return {};
        });

    // --- Theme & Particles ---
    const themeToggleBtns = document.querySelectorAll('.theme-toggle');
    
    const savedTheme = localStorage.getItem('theme') || (window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');

    const updateThemeAssets = (theme) => {
        themeToggleBtns.forEach(btn => {
            const img = btn.querySelector('img');
            if (theme === 'light') {
                img.src = 'static/dark.png';
                img.alt = 'Toggle dark mode';
            } else {
                img.src = 'static/sun.svg';
                img.alt = 'Toggle light mode';
            }
        });
    };
    
    updateThemeAssets(savedTheme);

    const particleColor = getComputedStyle(document.body).getPropertyValue('--particle-color').trim();
    tsParticles.load('tsparticles', { 
        fullScreen: { enable: true, zIndex: 0 }, 
        particles: { 
            number: { value: 40, density: { enable: true, area: 800 } }, 
            color: { value: particleColor }, 
            shape: { type: 'circle' }, 
            opacity: { value: 0.2, }, 
            size: { value: 1.5, random: { enable: true, minimumValue: 1 } }, 
            links: { enable: true, distance: 150, color: particleColor, opacity: 0.1, width: 1 }, 
            move: { enable: true, speed: 0.5, direction: 'none', random: false, straight: false, outModes: { default: 'out' } }
        }, 
        detectRetina: true, 
        background: { color: 'transparent' }
    });
    
    themeToggleBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const isLight = document.documentElement.classList.toggle('light-mode');
            const newTheme = isLight ? 'light' : 'dark';
            localStorage.setItem('theme', newTheme);
            updateThemeAssets(newTheme);
            const particlesContainer = tsParticles.domItem(0);
            if (particlesContainer) {
                const newParticleColor = getComputedStyle(document.body).getPropertyValue('--particle-color').trim();
                particlesContainer.options.particles.color.value = newParticleColor;
                particlesContainer.options.particles.links.color = newParticleColor;
                particlesContainer.refresh();
            }
        });
    });
    
    function sanitizeHTML(str) {
        if (str === null || str === undefined) { return ''; }
        const temp = document.createElement('div');
        temp.textContent = String(str);
        return temp.innerHTML;
    }

    function awaitImages(urls) {
        const promises = urls.filter(url => !!url).map(url => {
            return new Promise((resolve) => {
                const img = new Image();
                img.onload = resolve;
                img.onerror = resolve;
                img.src = url;
            });
        });
        return Promise.all(promises);
    }
    
    function preloadImages() {
        const imageUrls = [ 'static/user.jpg', 'static/maps/unknown.png', 'static/maps/icons/unknown_icon.webp', 'static/flags/un.png', 'static/steam.svg', 'static/faceit.svg', 'static/globe.svg', 'static/crosshair.png', 'static/headshot.png', 'static/trophy2.png', 'static/fire.png', 'static/sun.svg', 'static/dark.png' ];
        for (let i = 0; i <= 10; i++) { imageUrls.push(`static/level${i}.svg`); }
        imageUrls.forEach(src => { const img = new Image(); img.src = src; });
    }

    preloadImages();

    const headerTitles = document.querySelectorAll('.header-title');
    const mainInput = document.getElementById('nickname');
    const headerInput = document.getElementById('header-nickname');

    function updateResponsiveElements() {
        const is600 = window.innerWidth <= 600;
        const isResults = document.body.classList.contains('results-shown');

        const newTitleHTML = (is600 && isResults) ? '<span class="purple-text">F</span>S.gg' : '<span class="purple-text">faceit</span>stats.gg';

        headerTitles.forEach((title) => { 
            if (title.closest('#main-header')) { 
                title.innerHTML = newTitleHTML;
            } 
        });
        
        mainInput.placeholder = is600 ? 'Nickname' : 'Your faceit nickname';
        headerInput.placeholder = is600 ? 'Player...' : 'Search a player...';
    }

    let lastUpdatedTimestamp = null;
    let timestampIntervalId = null;

    function formatTimeAgo(isoString) {
        if (!isoString) return '';
        const now = new Date();
        const past = new Date(isoString);
        const seconds = Math.floor((now - past) / 1000);
        
        const minutes = Math.floor(seconds / 60);
        if (minutes < 1) return "Last refresh just now";
        if (minutes < 60) return `Last refresh ${minutes} minute${minutes > 1 ? 's' : ''} ago`;

        const hours = Math.floor(minutes / 60);
        if (hours < 24) return `Last refresh ${hours} hour${hours > 1 ? 's' : ''} ago`;

        const days = Math.floor(hours / 24);
        return `Last refresh ${days} day${days > 1 ? 's' : ''} ago`;
    }

    function updateTimestampDisplay() {
        const mobileEl = document.getElementById('timestamp-mobile');
        const text = formatTimeAgo(lastUpdatedTimestamp);

        if (lastUpdatedTimestamp) {
            if (mobileEl) {
                mobileEl.textContent = text;
                mobileEl.classList.remove('hidden');
            }
        } else {
            if (mobileEl) mobileEl.classList.add('hidden');
        }
    }
    
    function startTimestampUpdates() {
        if (timestampIntervalId) clearInterval(timestampIntervalId);
        updateTimestampDisplay();
        timestampIntervalId = setInterval(updateTimestampDisplay, 30000);
    }

    function stopTimestampUpdates() {
        if (timestampIntervalId) clearInterval(timestampIntervalId);
        const mobileEl = document.getElementById('timestamp-mobile');
        if (mobileEl) mobileEl.classList.add('hidden');
    }
    
    // Helper function to determine region from country code
    function getRegionFromCountry(countryCode) {
        if (!countryCode) return null;
        const country = countryCode.toUpperCase();
        const countryToRegionMap = {
            'US': 'NA', 'CA': 'NA', 'MX': 'NA',
            'BR': 'SA', 'AR': 'SA', 'CL': 'SA', 'PE': 'SA', 'CO': 'SA', 'UY': 'SA', 'VE': 'SA',
            'AU': 'OCE', 'NZ': 'OCE',
            'SG': 'SEA', 'MY': 'SEA', 'PH': 'SEA', 'ID': 'SEA', 'TH': 'SEA', 'VN': 'SEA'
        };
        // Default to EU if not in any other specific region map, as it's the largest region
        return countryToRegionMap[country] || 'EU';
    }

    const LEVEL_GRADIENTS = { 0: 'linear-gradient(90deg, #718096, #5a6473)', 1: 'linear-gradient(90deg, #d3d3d3, #b0b0b0)', 2: 'linear-gradient(90deg, #71c474, #1cdc05)', 3: 'linear-gradient(90deg, #71c474, #1cdc05)', 4: 'linear-gradient(90deg, #fcec5c, #faca04)', 5: 'linear-gradient(90deg, #fcec5c, #faca04)', 6: 'linear-gradient(90deg, #fcec5c, #faca04)', 7: 'linear-gradient(90deg, #fcec5c, #faca04)', 8: 'linear-gradient(90deg, #f58544, #fa630c)', 9: 'linear-gradient(90deg, #f58a4c, #fa630c)', 10: 'linear-gradient(90deg, #de4646, #fc1c04)', };
    const TEAMS = [ { name: 'Team Vitality', players: [ { name: 'ZywOo', nickname: 'ZywOo' }, { name: 'apEX', nickname: 'apEX' }, { name: 'flameZ', nickname: 'flameZ-' }, { name: 'mezii', nickname: 'mezii--' }, { name: 'ropz', nickname: 'ropz' }, ], }, { name: 'FaZe Clan', players: [ { name: 'karrigan', nickname: 'karrigan' }, { name: 's1mple', nickname: 's1mple' }, { name: 'frozen', nickname: 'frozen_-' }, { name: 'rain', nickname: 'rain' }, { name: 'elige', nickname: 'EliGE' }, ], }, { name: 'Team Spirit', players: [ { name: 'chopper', nickname: 'Chopperis' }, { name: 'magixx', nickname: '-MagiX' }, { name: 'donk', nickname: 'donk666' }, { name: 'zont1x', nickname: 'zont1x' }, { name: 'sh1ro', nickname: 'sh1ro' }, ], }, ];
    const API_BASE_URL = 'https://faceit-stats-api.onrender.com';
    const INITIAL_DISPLAY_LIMIT = 100;

    let resultsAreVisible = false;
    let currentLeaderboardState = { region: 'EU', limit: INITIAL_DISPLAY_LIMIT, offset: 0, data: [], isLoading: false, isLastPage: false };

    const mainHeader = document.getElementById('main-header');
    const headerTabsContainer = document.getElementById('header-tabs-container');
    const playerOutput = document.getElementById('player-output');
    const leaderboardOutput = document.getElementById('leaderboard-output');
    const fetchBtn = document.getElementById('fetch-btn');
    const headerFetchBtn = document.getElementById('header-fetch-btn');
    const featuredPlayersContainer = document.getElementById('featured-players');
    const tabsContainer = document.querySelector('.tabs');
    const playerSearchView = document.getElementById('player-search-view');
    const leaderboardView = document.getElementById('leaderboard-view');
    const errorMessageEl = document.getElementById('error-message');
    const safeStat = (value, fallback = 'N/A') => value !== null && value !== undefined ? value : fallback;
    const formatNumber = (num) => { const parsedNum = parseFloat(num); return !isNaN(parsedNum) ? parsedNum.toLocaleString('en-US') : 'N/A'; };
    const showErrorMessage = (message) => { errorMessageEl.textContent = message; errorMessageEl.style.color = 'var(--loss-color)'; };

    function setupResultsView() {
        if (resultsAreVisible) return;
        document.body.classList.add('results-shown');
        headerTabsContainer.appendChild(tabsContainer);
        resultsAreVisible = true;
    }

    function showView(viewId) {
        errorMessageEl.textContent = '';
        stopTimestampUpdates();

        document.body.classList.remove('player-search-active', 'leaderboard-active');
        if (viewId) {
            document.body.classList.add(`${viewId.replace('-view', '')}-active`);
        }

        tabsContainer.querySelectorAll('.tab-button').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.view === viewId);
        });

        if (viewId === 'player-search-view') {
            leaderboardOutput.classList.add('hidden');
            leaderboardView.classList.add('hidden');
            if (playerOutput.classList.contains('hidden')) {
                document.title = originalTitle;
                playerSearchView.classList.remove('hidden');
                featuredPlayersContainer.classList.remove('hidden');
            } else {
                playerSearchView.classList.add('hidden');
                featuredPlayersContainer.classList.add('hidden');
            }
        } else if (viewId === 'leaderboard-view') {
            document.title = originalTitle;
            setupResultsView();
            playerOutput.classList.add('hidden');
            playerSearchView.classList.add('hidden');
            featuredPlayersContainer.classList.add('hidden');
            leaderboardOutput.classList.remove('hidden');
            leaderboardView.classList.remove('hidden');
            
            if (!leaderboardOutput.dataset.initialized) {
                handleRegionClick(currentLeaderboardState.region);
            } else {
                startTimestampUpdates();
            }
        }
        updateResponsiveElements();
    }

    function buildLeaderboardShell(region) {
        const regions = ['EU', 'NA', 'SA', 'OCE', 'SEA', 'All'];
        const displayRegionName = { All: 'All Regions', EU: 'Europe', NA: 'North America', SA: 'South America', OCE: 'Oceania', SEA: 'Southeast Asia' }[region] || region.toUpperCase();
        
        leaderboardView.innerHTML = `
            <div class="leaderboard-header">
                <h2 class="leaderboard-title">${`Top 100 ${sanitizeHTML(displayRegionName)}`}</h2>
            </div>
            <div class="region-selector-container" id="region-selector">
                ${regions.map((r) =>`<button class="region-selector-btn ${r === region ? 'active' : ''}" data-region="${r}">${r}</button>`).join('')}
            </div>
            <div id="timestamp-mobile" class="leaderboard-timestamp hidden"></div>`;
        
        const podiumContainer = leaderboardOutput.querySelector('#leaderboard-podium-container');
        const tableContainer = leaderboardOutput.querySelector('#leaderboard-table-container');

        if(podiumContainer) podiumContainer.innerHTML = '';
        if(tableContainer) tableContainer.innerHTML = `<div class="spinner-wrapper"><div class="details-spinner"></div></div>`;
    }

    function handleRegionClick(region) {
        buildLeaderboardShell(region);
        showErrorMessage('');
        currentLeaderboardState = { region, limit: INITIAL_DISPLAY_LIMIT, offset: 0, data: [], isLoading: false, isLastPage: false };
        fetchRankings(true);
    }

    async function fetchRankings(isNewFetch = false) {
        if (currentLeaderboardState.isLoading) return;
        currentLeaderboardState.isLoading = true;

        const tableContainer = leaderboardOutput.querySelector('#leaderboard-table-container');
        const showMoreBtn = leaderboardOutput.querySelector('.show-more-btn');
        if (!isNewFetch && showMoreBtn) {
            showMoreBtn.disabled = true;
            showMoreBtn.innerHTML = `<span class="button-spinner"></span> Loading...`;
        }

        try {
            const { region, limit, offset } = currentLeaderboardState;
            const response = await fetch(`${API_BASE_URL}/rankings/games/cs2/regions/${region}?limit=${limit}&offset=${offset}`);
            if (!response.ok) { throw new Error('API Error'); }

            const data = await response.json();
            const newPlayers = data.players; 
            
            if (data.last_updated) {
                lastUpdatedTimestamp = data.last_updated;
                startTimestampUpdates();
            }

            const isLastPage = newPlayers.length < limit;
            currentLeaderboardState.isLastPage = isLastPage;

            if (isNewFetch) {
                currentLeaderboardState.data = newPlayers;
            } else {
                currentLeaderboardState.data.push(...newPlayers);
            }
            renderRankings(currentLeaderboardState.data, true, isLastPage);
            currentLeaderboardState.offset += newPlayers.length;
            leaderboardOutput.dataset.initialized = 'true';
        } catch (error) {
            if (tableContainer) {
                tableContainer.innerHTML = '<p style="text-align:center; padding: 2rem;">Could not load leaderboard data.</p>';
            }
            showErrorMessage("Failed to connect to server.");
            leaderboardOutput.dataset.initialized = '';
        } finally {
            currentLeaderboardState.isLoading = false;
            const finalShowMoreBtn = leaderboardOutput.querySelector('.show-more-btn');
            if (finalShowMoreBtn) {
                finalShowMoreBtn.disabled = false;
                finalShowMoreBtn.innerHTML = 'Show More';
            }
        }
    }

    function renderPodium(podiumPlayers) {
        const podiumContainer = document.getElementById('leaderboard-podium-container');
        if (!podiumContainer) return;

        const [p1, p2, p3] = podiumPlayers;
        const podiumOrder = [p2, p1, p3]; // Render as #2, #1, #3

        const podiumHTML = podiumOrder.map((player, index) => {
            if (!player) return '';
            const rank = player.position;
            const nickname = sanitizeHTML(player.nickname);
            const avatar = sanitizeHTML(player.avatar) || 'static/user.jpg';
            const elo = formatNumber(player.faceit_elo);
            const level = safeStat(player.game_skill_level, 0);
            const country = sanitizeHTML(player.country) || 'un';

            return `
                <div class="podium-item podium-item-${rank}" data-nickname="${nickname}">
                    <div class="podium-rank">#${rank}</div>
                    <img src="${avatar}" alt="${nickname}" class="podium-avatar" onerror="this.src='static/user.jpg';">
                    <div class="podium-name-group">
                        <img src="static/flags/${country.toLowerCase()}.png" class="podium-flag" alt="${country}" onerror="this.src='static/flags/un.png';">
                        <div class="podium-nickname">${nickname}</div>
                    </div>
                    <div class="podium-elo-level-group">
                        <img src="static/level${level}.svg" class="podium-level-icon" alt="Level ${level}" onerror="this.onerror=null; this.src='static/level0.svg';">
                        <div class="podium-elo">${elo} ELO</div>
                    </div>
                </div>
            `;
        }).join('');

        podiumContainer.innerHTML = `<div class="leaderboard-podium">${podiumHTML}</div>`;
        podiumContainer.querySelectorAll('.podium-item').forEach(item => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                mainInput.value = '';
                headerInput.value = e.currentTarget.dataset.nickname;
                showView('player-search-view');
                fetchStats();
                window.scrollTo({ top: 0, behavior: 'smooth' });
            });
        });
    }

    function renderRankings(playersToRender, isNew, isLastPage) {
        const tableContainer = leaderboardOutput.querySelector('#leaderboard-table-container');
        const podiumContainer = leaderboardOutput.querySelector('#leaderboard-podium-container');
        
        const isDesktop = window.innerWidth > 900;
        let allPlayers = [...playersToRender];
        let podiumPlayers = [];
        let tablePlayers = [];

        if (isDesktop && allPlayers.length >= 3) {
            podiumPlayers = allPlayers.slice(0, 3);
            tablePlayers = allPlayers.slice(3);
        } else {
            tablePlayers = allPlayers;
        }

        if (isNew) {
            podiumContainer.innerHTML = '';
            if (isDesktop && podiumPlayers.length > 0) {
                renderPodium(podiumPlayers);
            }
            tableContainer.innerHTML = `<div class="leaderboard-container"><div class="leaderboard-table-wrapper"><table class="leaderboard-table"><thead><tr><th>#</th><th>Week Change</th><th>Player</th><th>Level</th><th>Elo</th><th>Wins</th></tr></thead><tbody></tbody></table></div></div>`;
        }
        
        let tbody = tableContainer.querySelector('tbody');
        if (!tbody) return;

        if (tablePlayers.length === 0 && podiumPlayers.length === 0) {
            tableContainer.innerHTML = '<p style="text-align:center; padding: 2rem;">No players found for this region.</p>';
            return;
        }

        tbody.innerHTML = ''; // Clear previous rows before rendering new ones

        tablePlayers.forEach((player) => {
            const row = document.createElement('tr');
            row.addEventListener('click', () => { const nicknameLink = row.querySelector('.leaderboard-nickname'); if (nicknameLink) nicknameLink.click(); });
            const level = safeStat(player.game_skill_level, 0);
            const steamLink = player.steam_id_64 ? `<a href="https://steamcommunity.com/profiles/${player.steam_id_64}" target="_blank" rel="noopener noreferrer" class="leaderboard-icon-link steam-icon-link" title="View on Steam" onclick="event.stopPropagation()"><img src="static/steam.svg" alt="Steam Profile"></a>` : '';
            const faceitLink = `<a href="https://www.faceit.com/en/players/${encodeURIComponent(safeStat(player.nickname))}" target="_blank" rel="noopener noreferrer" class="leaderboard-icon-link faceit-icon-link" title="View on FACEIT" onclick="event.stopPropagation()"><img src="static/faceit.svg" alt="Faceit Profile"></a>`;
            let weeklyChangeHTML = '<td>-</td>';
            if (player.weekly_change > 0) weeklyChangeHTML = `<td class="week-change-up">▲ ${player.weekly_change}</td>`;
            else if (player.weekly_change < 0) weeklyChangeHTML = `<td class="week-change-down">▼ ${Math.abs(player.weekly_change)}</td>`;
            const nickname = sanitizeHTML(player.nickname);
            const country = sanitizeHTML(player.country) || 'un';
            row.innerHTML = `<td>${player.position}</td>${weeklyChangeHTML}<td><div class="leaderboard-player-cell"><img src="${sanitizeHTML(player.avatar) || 'static/user.jpg'}" alt="${nickname}" class="leaderboard-avatar" onerror="this.src='static/user.jpg';"><img src="static/flags/${country.toLowerCase()}.png" class="flag-img" alt="${country}" onerror="this.src='static/flags/un.png';"><div class="leaderboard-nickname-group"><a href="#" class="leaderboard-nickname" data-nickname="${nickname}">${nickname}</a><div class="leaderboard-icon-links">${faceitLink}${steamLink}</div></div></div></td><td><img src="static/level${level}.svg" class="leaderboard-level-icon" alt="Level ${level}" onerror="this.onerror=null; this.src='static/level0.svg';"></td><td class="leaderboard-elo">${formatNumber(player.faceit_elo)}</td><td>${formatNumber(player.wins)}</td>`;
            tbody.appendChild(row);
        });

        addShowMoreButton(isLastPage, tableContainer);

        tbody.querySelectorAll('.leaderboard-nickname').forEach((link) => {
            link.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); mainInput.value = ''; headerInput.value = e.target.dataset.nickname; showView('player-search-view'); fetchStats(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
        });
    }

    function addShowMoreButton(isLastPage, container) {
        let showMoreBtn = container.querySelector('.show-more-btn');
        if (showMoreBtn) showMoreBtn.remove();
        if (!isLastPage && currentLeaderboardState.data.length < 300) {
            showMoreBtn = document.createElement('button');
            showMoreBtn.className = 'show-more-btn';
            showMoreBtn.textContent = 'Show More';
            container.querySelector('.leaderboard-container').appendChild(showMoreBtn);
            showMoreBtn.addEventListener('click', () => fetchRankings(false));
        }
    }
    
    function createAvatarWithLevelIcon(avatarUrl, level) {
        const wrapper = document.createElement('div');
        wrapper.className = 'avatar-wrapper';
        const avatar = document.createElement('img');
        avatar.src = avatarUrl || 'static/user.jpg';
        avatar.alt = 'Player Avatar';
        avatar.id = 'player-avatar';
        avatar.onerror = () => { avatar.src = 'static/user.jpg'; };
        const levelIcon = document.createElement('img');
        levelIcon.src = `static/level${level >= 1 && level <= 10 ? level : 0}.svg`;
        levelIcon.alt = `Level ${level} icon`;
        levelIcon.className = 'level-icon';
        wrapper.appendChild(avatar);
        wrapper.appendChild(levelIcon);
        return wrapper;
    }

    function createLevelProgressBar(playerElo, playerLevel) {
        const eloRanges = [ { level: 1, min: 1, max: 500 }, { level: 2, min: 501, max: 750 }, { level: 3, min: 751, max: 900 }, { level: 4, min: 901, max: 1050 }, { level: 5, min: 1051, max: 1200 }, { level: 6, min: 1201, max: 1350 }, { level: 7, min: 1351, max: 1530 }, { level: 8, min: 1531, max: 1750 }, { level: 9, min: 1751, max: 2000 }, { level: 10, min: 2001, max: Infinity }, ];
        const section = document.createElement('div');
        section.className = 'progress-section';
        const safePlayerLevel = typeof playerLevel === 'number' && playerLevel >= 1 && playerLevel <= 10 ? playerLevel : 0;
        const VIRTUAL_ELO_FOR_LVL_10 = 250;
        const barStartElo = eloRanges[0].min;
        const barEndElo = eloRanges[9].min + VIRTUAL_ELO_FOR_LVL_10;
        const totalBarSpan = barEndElo - barStartElo;
        let playerProgressPercentage = playerElo === null || isNaN(playerElo) ? 0 : Math.max(0, Math.min(100, ((playerElo - barStartElo) / totalBarSpan) * 100));
        let eloToNextText = 'Max Level';
        if (safePlayerLevel === 0 || playerElo === null || isNaN(playerElo)) eloToNextText = 'Unranked or No ELO';
        else if (safePlayerLevel < 10) {
            const nextLevel = safePlayerLevel + 1;
            const eloNeeded = eloRanges.find((r) => r.level === nextLevel).min;
            const eloDiff = eloNeeded - playerElo;
            eloToNextText = eloDiff > 0 ? `${eloDiff} ELO to Level ${nextLevel}` : `You are Level ${playerLevel}`;
        }
        section.innerHTML = `<div class="progress-info"><span>Level 1</span><span class="elo-to-next">${eloToNextText}</span><span>Level 10</span></div><div class="progress-bar-track"><div class="progress-bar-fill"></div><div class="player-elo-marker" title="${playerElo !== null && !isNaN(playerElo) ? playerElo + ' ELO' : 'No ELO'}"></div></div><div class="level-markers"></div>`;
        section.querySelector('.progress-bar-fill').style.background = LEVEL_GRADIENTS[safePlayerLevel] || LEVEL_GRADIENTS[0];
        section.style.setProperty('--progress-width', `${playerProgressPercentage}%`);
        const progressBarTrack = section.querySelector('.progress-bar-track');
        eloRanges.slice(1).forEach((range) => {
            const thresholdPosition = ((range.min - barStartElo) / totalBarSpan) * 100;
            if (thresholdPosition < 100) {
                const markerLine = document.createElement('div');
                markerLine.className = 'level-threshold-marker';
                markerLine.style.left = `${thresholdPosition}%`;
                progressBarTrack.appendChild(markerLine);
            }
        });
        const markersContainer = section.querySelector('.level-markers');
        eloRanges.forEach((range) => {
            const marker = document.createElement('div');
            const wrapLevels = [3, 4, 5, 6, 7, 8];
            const isWrap = wrapLevels.includes(range.level);
            marker.className = `level-marker ${range.level === safePlayerLevel ? 'active' : ''} ${isWrap ? 'wrap' : ''}`;
            const segmentStartElo = range.min;
            const segmentEndElo = range.level < 10 ? eloRanges[range.level].min - 1 : barEndElo;
            const segmentCenterElo = segmentStartElo + (segmentEndElo - segmentStartElo) / 2;
            let positionPercentage = Math.max(0, Math.min(100, ((segmentCenterElo - barStartElo) / totalBarSpan) * 100));
            marker.style.left = `${positionPercentage}%`;
            let rangeText = range.max === Infinity ? `${range.min}+` : `${range.min} - ${range.max}`;
            marker.title = `Level ${range.level}: ${rangeText} ELO`;
            marker.innerHTML = `<img src="static/level${range.level}.svg" class="level-icon-img" alt="Level ${range.level}"><div class="level-elo-range">${rangeText}</div>`;
            markersContainer.appendChild(marker);
        });
        setTimeout(() => section.classList.add('is-visible'), 100);
        return section;
    }

    function renderClutchCharts(statsData) {
        const chartConfigs = [
            { canvasId: 'clutchChart1v1', winRate: statsData['1v1 Win Rate'] },
            { canvasId: 'clutchChart1v2', winRate: statsData['1v2 Win Rate'] }
        ];

        const style = getComputedStyle(document.documentElement);
        const primaryColor = style.getPropertyValue('--primary-gradient-end').trim();
        const bgColor = style.getPropertyValue('--doughnut-chart-bg').trim();
        const cardBgColor = style.getPropertyValue('--card-background').trim();

        chartConfigs.forEach((config) => {
            const canvas = document.getElementById(config.canvasId);
            if (!canvas) return;
            const winPercentage = Math.round(parseFloat(safeStat(config.winRate, 0)) * 100);
            (canvas.parentElement.querySelector('.chart-percentage') || {}).textContent = `${winPercentage}%`;

            new Chart(canvas, {
                type: 'doughnut',
                data: {
                    datasets: [{
                        data: [winPercentage, 100 - winPercentage],
                        backgroundColor: [primaryColor, bgColor],
                        borderColor: cardBgColor,
                        borderWidth: 2,
                        hoverOffset: 4
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    cutout: '65%',
                    plugins: {
                        legend: { display: false },
                        tooltip: { enabled: false }
                    }
                }
            });
        });
    }

    function renderRecentMatchesTimeline(historyData) {
        if (!historyData || historyData.length === 0) return document.createDocumentFragment();
        const timeline = document.createElement('div');
        timeline.className = 'recent-matches-timeline';
        historyData.slice(0, 10).reverse().forEach((match) => {
            const mapName = sanitizeHTML(match.details?.mapName.replace('de_', '')) || 'unknown';
            timeline.innerHTML += `<a href="https://www.faceit.com/en/cs2/room/${match.matchId}" class="match-point-link" target="_blank" rel="noopener noreferrer" title="View match ${match.matchId} on FACEIT"><img src="static/maps/icons/${mapName}_icon.webp" class="match-point-icon" title="${mapName}" onerror="this.onerror=null;this.src='static/maps/icons/unknown_icon.webp';"><div class="match-point-dot ${match.result.toLowerCase()}"></div></a>`;
        });
        const container = document.createElement('div');
        container.className = 'timeline-container';
        container.appendChild(timeline);
        return container;
    }

    function renderNewStats(statsData, mapData, historyData) {
        const container = document.createElement('div');
        container.className = 'stats-grid-container';
        const matches = safeStat(statsData.Matches, 0);
        const wins = safeStat(statsData.Wins, 0);
        const recentResultsHTML = historyData.slice(0, 5).reverse().map((m) => `<span class="${m.result.toLowerCase()}-color">${sanitizeHTML(m.result.charAt(0))}</span>`).join(' ');
        let recentWins = 0, recentLosses = 0;
        historyData.slice(0, 10).forEach(m => m.result === 'Win' ? recentWins++ : recentLosses++);
        let currentWinStreak = 0;
        for (const match of historyData) { if (match.result === 'Win') currentWinStreak++; else break; }
        let mapStatsHTML = '<p style="color: var(--text-color-subtle); font-size: 0.9rem; text-align: center; padding-top: 1rem;">No map data available.</p>';
        if (mapData && mapData.length > 0) {
            const maxMatches = mapData[0].matches;
            mapStatsHTML = mapData.map((map) => `<div class="map-list-item"><div class="map-list-info"><img src="static/maps/icons/${sanitizeHTML(map.name.toLowerCase())}_icon.webp" alt="${sanitizeHTML(map.name)}" class="map-list-icon"><span class="map-list-name">${sanitizeHTML(map.name)}</span></div><div class="map-list-bar-container"><div class="map-list-bar-fill" style="width: ${maxMatches > 0 ? (map.matches / maxMatches) * 100 : 0}%;"></div></div><span class="map-list-matches">${sanitizeHTML(map.matches)}</span></div>`).join('');
        }
        container.innerHTML = `<div class="stats-row"><div class="stats-card stats-card-centered"><h3 class="stats-card-title">Performance</h3><div class="stat-group"><p class="stat-main recent-wl-string">${recentResultsHTML||'N/A'}</p></div><div class="stat-group"><p class="stat-main">${formatNumber(matches)}</p><p class="stat-sub">Matches</p></div><div class="stat-group"><p class="stat-main" style="font-size: 1.2rem;">W: ${wins}&nbsp;&nbsp;&nbsp;L: ${matches > 0 ? matches - wins : 0}</p><p class="stat-sub">Longest Streak: ${safeStat(statsData['Longest Win Streak'], 0)}</p></div></div><div class="stats-card clutch-card"><h3 class="stats-card-title">Clutch Success</h3><div class="chart-container-wrapper"><div class="chart-container"><p class="chart-heading">1v1</p><div class="chart-canvas-wrapper"><canvas id="clutchChart1v1"></canvas><div class="chart-percentage"></div></div><p class="chart-total-wins">${formatNumber(safeStat(statsData['Total 1v1 Wins'], 0))} Wins</p></div><div class="chart-container"><p class="chart-heading">1v2</p><div class="chart-canvas-wrapper"><canvas id="clutchChart1v2"></canvas><div class="chart-percentage"></div></div><p class="chart-total-wins">${formatNumber(safeStat(statsData['Total 1v2 Wins'], 0))} Wins</p></div></div></div></div><div class="stats-row"><div class="stats-card overall-stats-card"><h3 class="stats-card-title">Match Stats</h3><div class="summary-stats-container"><div class="stat-group-with-icon"><img src="static/trophy2.png" class="summary-stat-icon" alt="Recent W/L"><div class="stat-text-block"><p class="stat-main">${recentWins}W - ${recentLosses}L</p><p class="stat-sub">Last 10</p></div></div><div class="stat-group-with-icon"><img src="static/fire.png" class="summary-stat-icon" alt="Win Streak"><div class="stat-text-block"><p class="stat-main">${currentWinStreak}</p><p class="stat-sub">Win Streak</p></div></div></div></div><div class="stats-card map-stats-card"><h3 class="stats-card-title">Most Played Maps</h3><div class="map-stats-list">${mapStatsHTML}</div></div></div>`;
        return container;
    }

    function formatRelativeDate(timestamp) {
        const now = new Date();
        const matchDate = new Date(timestamp * 1000);
        const diffDays = Math.floor((now - matchDate) / (1000 * 60 * 60 * 24));
        if (diffDays === 0) return 'Today';
        if (diffDays === 1) return 'Yesterday';
        return `${diffDays} days ago`;
    }

    const preloadObserver = new IntersectionObserver((entries, observer) => {
        entries.forEach((entry) => {
            if (entry.isIntersecting) {
                const matchRow = entry.target;
                if (!matchRow.scoreboardData) {
                    fetch(`${API_BASE_URL}/matches/${matchRow.dataset.matchId}/scoreboard`).then(res => res.ok ? res.json() : Promise.reject()).then(data => matchRow.scoreboardData = data).catch(err => console.error('Preload failed for match:', matchRow.dataset.matchId, err));
                }
                observer.unobserve(entry.target);
            }
        });
    }, { rootMargin: '100px' });

    function renderMatches(matchesWithDetails, listContainer) {
        matchesWithDetails.forEach((match) => {
            const details = match.details;
            if (!details) return;
            const matchRow = document.createElement('div');
            matchRow.className = `match-row ${match.result.toLowerCase()}`;
            matchRow.dataset.matchId = match.matchId;
            const mapImageName = sanitizeHTML(details.mapName.replace('de_', ''));
            const eloChange = match.eloChange ? `(${match.eloChange > 0 ? '+' : ''}${match.eloChange})` : '';
            matchRow.innerHTML = `<div class="match-content"><div class="match-header"><div class="match-result-group"><span class="match-result">${sanitizeHTML(match.result)}</span><span class="elo-change">${sanitizeHTML(eloChange)}</span></div><div class="match-meta"><a href="https://www.faceit.com/en/cs2/room/${match.matchId}" class="matchroom-link" target="_blank" rel="noopener noreferrer" title="View on FACEIT" onclick="event.stopPropagation()"><img src="static/faceit.svg" class="matchroom-icon" alt="Faceit Icon"> Matchroom</a><span class="match-date">${formatRelativeDate(match.date)}</span></div></div><div class="match-body"><div class="map-info"><img src="static/maps/${mapImageName}.png" alt="${sanitizeHTML(details.mapName)}" class="map-image" onerror="this.onerror=null;this.src='static/maps/unknown.png';"><span class="map-name-detail">${mapImageName}</span></div><div class="player-perf"><div class="perf-item"><span class="perf-title">K-A-D</span><span class="perf-value">${details.kills}-${details.assists}-${details.deaths}</span></div></div></div></div><div class="scoreboard-container"></div>`;
            listContainer.appendChild(matchRow);
            matchRow.addEventListener('click', handleMatchClick);
            preloadObserver.observe(matchRow);
        });
    }

    async function handleMatchClick(event) {
        const matchRow = event.currentTarget;
        const scoreboardContainer = matchRow.querySelector('.scoreboard-container');
        const historySection = matchRow.closest('.match-history-section');
        const mainPlayerId = historySection ? historySection.dataset.playerId : null;
        matchRow.classList.toggle('expanded');
        if (scoreboardContainer.innerHTML !== '' || !matchRow.classList.contains('expanded')) return;
        if (matchRow.scoreboardData) {
            renderScoreboard(matchRow.scoreboardData, scoreboardContainer, mainPlayerId);
            return;
        }
        scoreboardContainer.innerHTML = `<div class="spinner-wrapper"><div class="details-spinner"></div></div>`;
        try {
            const response = await fetch(`${API_BASE_URL}/matches/${matchRow.dataset.matchId}/scoreboard`);
            if (!response.ok) throw new Error('Failed to load scoreboard.');
            const data = await response.json();
            matchRow.scoreboardData = data;
            renderScoreboard(data, scoreboardContainer, mainPlayerId);
        } catch (error) {
            scoreboardContainer.innerHTML = `<p style="text-align:center; padding: 1rem; color: var(--loss-color);">${error.message}</p>`;
        }
    }

    function renderScoreboard(data, container, mainPlayerId) {
        let scoreboardHTML = '';
        data.teams.forEach((team) => {
            const maxStats = { 
                kills: Math.max(...team.players.map(p => p.kills)), 
                assists: Math.max(...team.players.map(p => p.assists)), 
                kdRatio: Math.max(...team.players.map(p => p.kdRatio)),
                hsPercentage: Math.max(...team.players.map(p => p.hsPercentage)),
                mvps: Math.max(...team.players.map(p => p.mvps))
            };
            const tableRows = team.players.map((player) => {
                const isTop = { 
                    kills: player.kills === maxStats.kills && maxStats.kills > 0, 
                    assists: player.assists === maxStats.assists && maxStats.assists > 0, 
                    kd: player.kdRatio === maxStats.kdRatio && maxStats.kdRatio > 0,
                    hs: player.hsPercentage === maxStats.hsPercentage && maxStats.hsPercentage > 0,
                    mvps: player.mvps === maxStats.mvps && maxStats.mvps > 0
                };
                const stat = (value, isTopStat) => isTopStat ? `<span class="top-stat">${sanitizeHTML(value)}</span>` : sanitizeHTML(value);
                const nickname = sanitizeHTML(player.nickname);
                return `<tr class="${player.playerId === mainPlayerId ? 'is-main-player' : ''}">
                                <td><img src="static/level${player.level}.svg" class="level-icon-sm" alt="Lvl ${player.level}"></td>
                                <td><a class="scoreboard-player-link" data-nickname="${nickname}">${nickname}</a></td>
                                <td>${stat(player.kills, isTop.kills)}</td>
                                <td>${stat(player.assists, isTop.assists)}</td>
                                <td>${sanitizeHTML(player.deaths)}</td>
                                <td>${stat(player.kdRatio.toFixed(2), isTop.kd)}</td>
                                <td>${stat(player.hsPercentage + '%', isTop.hs)}</td>
                                <td>${stat(player.mvps, isTop.mvps)}</td>
                            </tr>`;
            }).join('');
            scoreboardHTML += `<div class="team-section ${team.result.toLowerCase()}">
                                <div class="team-score-info">
                                    <div class="team-name-big">${sanitizeHTML(team.name)}</div>
                                    <div class="team-final-score">${sanitizeHTML(team.score)}</div>
                                    <div class="team-half-scores">
                                        <span>${sanitizeHTML(team.firstHalf)}</span>
                                        <span class="half-divider">/</span>
                                        <span>${sanitizeHTML(team.secondHalf)}</span>
                                    </div>
                                </div>
                                <div class="team-player-table">
                                    <table class="scoreboard-table">
                                        <thead>
                                            <tr><th>Lvl</th><th>Player</th><th>K</th><th>A</th><th>D</th><th>K/D</th><th>HS%</th><th>MVPs</th></tr>
                                        </thead>
                                        <tbody>${tableRows}</tbody>
                                    </table>
                                </div>
                               </div>`;
        });
        container.innerHTML = scoreboardHTML;
        container.querySelectorAll('.scoreboard-table tbody tr').forEach(row => row.addEventListener('click', e => { 
            e.preventDefault(); 
            e.stopPropagation(); 
            const link = row.querySelector('.scoreboard-player-link'); 
            if (link?.dataset.nickname) { 
                mainInput.value = link.dataset.nickname; 
                window.scrollTo({ top: 0, behavior: 'smooth' }); 
                fetchStats(); 
            } 
        }));
    }

    async function fetchMatchBatch(nickname, offset) {
        const response = await fetch(`${API_BASE_URL}/player/details/${encodeURIComponent(nickname)}?offset=${offset}`);
        if (!response.ok) { throw new Error(`API request failed with status ${response.status}`); }
        return await response.json();
    }

    async function initializeMatchHistory(playerId, nickname, placeholder, initialMatches) {
        if (!initialMatches || initialMatches.length === 0) {
            placeholder.innerHTML = `<div class="match-history-section"><h2 class="match-history-title">Match History</h2><p style="text-align:center;color:var(--text-color-muted);margin-top:1rem;">No recent CS2 matches found.</p></div>`;
            return;
        }
        const historySection = document.createElement('div');
        historySection.className = 'match-history-section';
        historySection.dataset.playerId = playerId;
        historySection.innerHTML = `<h2 class="match-history-title">Match History</h2><div class="match-list"></div>`;
        
        const listContainer = historySection.querySelector('.match-list');
        const initialSlice = initialMatches.slice(0, 5);
        renderMatches(initialSlice, listContainer);
        
        let matchesShown = initialSlice.length;

        if (initialMatches.length > 5) {
            const showMoreBtn = document.createElement('button');
            showMoreBtn.className = 'show-more-btn';
            showMoreBtn.textContent = 'Show More';
            historySection.appendChild(showMoreBtn);

            let isFirstClick = true;
            let currentOffset = 10;
            const matchesPerClick = 5;

            showMoreBtn.addEventListener('click', async () => {
                showMoreBtn.disabled = true;
                showMoreBtn.innerHTML = `<span class="button-spinner"></span> Loading...`;
                try {
                    let nextBatch = [];
                    if (isFirstClick) {
                        nextBatch = initialMatches.slice(5);
                        isFirstClick = false;
                    } else {
                        nextBatch = await fetchMatchBatch(nickname, currentOffset);
                    }

                    if (nextBatch && nextBatch.length > 0) {
                        renderMatches(nextBatch, listContainer);
                        matchesShown += nextBatch.length;

                        if (!isFirstClick) {
                            currentOffset += nextBatch.length;
                        }

                        if (nextBatch.length < matchesPerClick || matchesShown >= 25) {
                            showMoreBtn.remove();
                        } else {
                            showMoreBtn.disabled = false;
                            showMoreBtn.textContent = 'Show More';
                        }
                    } else {
                        showMoreBtn.remove();
                    }
                } catch (error) {
                    console.error("Error fetching more matches:", error);
                    showMoreBtn.textContent = 'Error';
                    showMoreBtn.style.backgroundColor = 'var(--loss-color)';
                }
            });
        }
        placeholder.replaceWith(historySection);
    }

    function displaySuggestions(suggestions) {
        errorMessageEl.innerHTML = `Did you mean: ${suggestions.map(p => `<a href="#" class="suggestion-link" data-nickname="${sanitizeHTML(p.nickname)}"><img src="static/level${p.level||0}.svg" class="suggestion-level-icon" alt="Lvl ${p.level||0}"> ${sanitizeHTML(p.nickname)}</a>`).join(', ')}`;
        errorMessageEl.style.color = 'var(--text-color-muted)';
    }

    async function fetchStats() {
        const startTime = performance.now();
        const mainNickname = mainInput.value.trim();
        const headerNickname = headerInput.value.trim();
        let nickname = mainNickname || headerNickname;
        showErrorMessage('');
        if (!nickname) return;
        const urlMatch = nickname.match(/^https?:\/\/(www\.)?faceit\.com\/[a-zA-Z-]+\/players\/([a-zA-Z0-9-_]+)/);
        if (urlMatch && urlMatch[2]) nickname = urlMatch[2];
        setupResultsView();
        showView('player-search-view');
        showButtonSpinner();
        playerOutput.innerHTML = `<div class="spinner-wrapper"><div class="details-spinner"></div></div>`;
        playerOutput.classList.remove('hidden');
        playerSearchView.classList.add('hidden');
        featuredPlayersContainer.classList.add('hidden');
        try {
            const response = await fetch(`${API_BASE_URL}/player/details/${encodeURIComponent(nickname)}`);
            if (!response.ok) {
                if (response.status === 404) {
                    try {
                        const suggestionsResponse = await fetch(`${API_BASE_URL}/suggest/players/${encodeURIComponent(nickname)}`);
                        if (suggestionsResponse.ok) {
                            const suggestions = await suggestionsResponse.json();
                            if (suggestions.length > 0) { displaySuggestions(suggestions); } else { showErrorMessage("Player not found."); }
                        }
                    } catch (e) { showErrorMessage("Player not found."); }
                } else {
                    const errorData = await response.json().catch(() => ({ detail: `Server error: ${response.status}` }));
                    showErrorMessage(errorData.detail);
                }
                document.title = originalTitle;
                throw new Error("Failed to fetch player details");
            }
            const data = await response.json();
            const { profile, stats, map_stats, match_history } = data;
            const saneNickname = sanitizeHTML(profile.nickname);
            document.title = `${saneNickname} - ${originalTitle}`;
            await awaitImages([ profile.avatar, `static/level${profile.cs2_level || 0}.svg`, `static/flags/${profile.country ? profile.country.toLowerCase() : 'un'}.png`, ...match_history.flatMap(match => match.details?.mapName ? [`static/maps/${match.details.mapName.replace('de_', '')}.png`, `static/maps/icons/${match.details.mapName.replace('de_', '')}_icon.webp`] : []), ...map_stats.slice(0, 5).map(map => `static/maps/icons/${map.name.toLowerCase()}_icon.webp`) ]);
            playerOutput.innerHTML = '';
            mainInput.value = ''; headerInput.value = '';
            headerInput.placeholder = saneNickname;
            const mainStatsWrapper = document.createElement('div');
            mainStatsWrapper.className = 'main-stats-wrapper';
            mainStatsWrapper.appendChild(createAvatarWithLevelIcon(profile.avatar, profile.cs2_level));
            const info = document.createElement('div');
            info.id = 'player-info';

            // --- Badge Logic Start ---
            await leaderboardCachePromise;
            let nameBadgeHTML = '';
            const playerRegion = getRegionFromCountry(profile.country || '');
            const playerId = profile.player_id;

            if (leaderboardCache && playerRegion && leaderboardCache[playerRegion] && playerId) {
                const isTopPlayer = leaderboardCache[playerRegion].some(p => p.player_id === playerId);
                if (isTopPlayer) {
                    nameBadgeHTML = `<span class="top-500-badge">Top 300</span>`;
                }
            }
            
            let globalRankHTML = '';
            if (profile.global_rank) {
                globalRankHTML = `<span class="player-global-rank" title="Global Rank #${formatNumber(profile.global_rank)}"><img src="static/globe.svg" alt="World Rank"> #${formatNumber(profile.global_rank)}</span>`;
            }
            // --- Badge Logic End ---

            info.innerHTML = `<div class="name-elo-container"><div class="name-flag-group"><img src="static/flags/${profile.country ? sanitizeHTML(profile.country.toLowerCase()) : 'un'}.png" alt="${sanitizeHTML(profile.country)||'N/A'}" class="flag-img" onerror="this.src='static/flags/un.png';"><a class="player-nickname-link" href="https://steamcommunity.com/profiles/${profile.steam_id_64}" target="_blank" rel="noopener noreferrer" title="View Steam Profile">${saneNickname}</a>${nameBadgeHTML}<a href="https://www.faceit.com/en/players/${encodeURIComponent(profile.nickname)}" target="_blank" rel="noopener noreferrer" class="faceit-link" title="View on Faceit"><img src="static/faceit.svg" alt="Faceit Profile" style="width:16px;height:16px;"></a></div><div class="elo-rank-group"><span class="player-elo">${profile.cs2_elo ? formatNumber(profile.cs2_elo) + ' ELO' : 'N/A ELO'}</span>${globalRankHTML}</div></div><div class="stats-container"><div class="stat-item"><div class="stat-title"><img src="static/crosshair.png" class="stat-icon"> K/D</div><div class="stat-value">${parseFloat(stats['K/D Ratio']).toFixed(2)}</div></div><div class="stat-item"><div class="stat-title"><img src="static/headshot.png" class="stat-icon"> HS%</div><div class="stat-value">${parseFloat(stats['Headshots %']).toFixed(0)}%</div></div><div class="stat-item"><div class="stat-title"><img src="static/trophy2.png" class="stat-icon"> Win Rate</div><div class="stat-value">${parseFloat(stats['Win Rate %']).toFixed(0)}%</div></div></div>`;
            
            mainStatsWrapper.appendChild(info);
            playerOutput.appendChild(mainStatsWrapper);
            playerOutput.appendChild(renderRecentMatchesTimeline(match_history));
            playerOutput.appendChild(createLevelProgressBar(profile.cs2_elo, profile.cs2_level));
            const newStatsContent = renderNewStats(stats, map_stats, match_history);
            playerOutput.appendChild(newStatsContent);
            renderClutchCharts(stats);
            const matchHistoryPlaceholder = document.createElement('div');
            playerOutput.appendChild(matchHistoryPlaceholder);
            initializeMatchHistory(profile.player_id, profile.nickname, matchHistoryPlaceholder, match_history);
        } catch (error) {
            document.title = originalTitle;
            playerOutput.innerHTML = '';
            playerOutput.classList.add('hidden');
            playerSearchView.classList.remove('hidden');
            featuredPlayersContainer.classList.remove('hidden');
        } finally {
            hideButtonSpinner();
            const endTime = performance.now();
            const duration = (endTime - startTime) / 1000;
            console.log(`Load time: ${duration.toFixed(1)} seconds`);
        }
    }

    function showButtonSpinner() {
        fetchBtn.disabled = true; fetchBtn.innerHTML = `<span class="button-spinner"></span>`;
        headerFetchBtn.disabled = true; headerFetchBtn.innerHTML = `<span class="button-spinner"></span>`;
    }

    function hideButtonSpinner() {
        fetchBtn.disabled = false; fetchBtn.textContent = 'Search';
        headerFetchBtn.disabled = false; headerFetchBtn.textContent = 'Search';
    }

    function displayRandomTeam() {
        const randomTeam = TEAMS[Math.floor(Math.random() * TEAMS.length)];
        const textElement = featuredPlayersContainer.querySelector('p');
        const listElement = featuredPlayersContainer.querySelector('ul');
        if (!textElement || !listElement) return;
        textElement.textContent = `Or try one of these players from ${sanitizeHTML(randomTeam.name)}:`;
        listElement.innerHTML = '';
        randomTeam.players.forEach(player => {
            const listItem = document.createElement('li');
            const link = document.createElement('a');
            link.href = '#';
            link.dataset.nickname = sanitizeHTML(player.nickname);
            link.textContent = sanitizeHTML(player.name);
            listItem.appendChild(link);
            listElement.appendChild(listItem);
        });
    }
    
    // Initial setup and event listeners
    updateResponsiveElements();
    window.addEventListener('resize', () => {
        updateResponsiveElements();
    });

    tabsContainer.addEventListener('click', (e) => { if (e.target.matches('.tab-button')) showView(e.target.dataset.view); });
    
    leaderboardView.addEventListener('click', (e) => {
        if (e.target.matches('.region-selector-btn')) {
            const newRegion = e.target.dataset.region;
            if (newRegion !== currentLeaderboardState.region) {
                handleRegionClick(newRegion);
            }
        }
    });

    fetchBtn.addEventListener('click', fetchStats);
    headerFetchBtn.addEventListener('click', fetchStats);
    mainInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fetchStats(); } });
    headerInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fetchStats(); } });
    featuredPlayersContainer.addEventListener('click', (e) => { if (e.target.matches('a[data-nickname]')) { e.preventDefault(); mainInput.value = e.target.dataset.nickname; fetchStats(); } });
    errorMessageEl.addEventListener('click', (e) => { const target = e.target.closest('.suggestion-link'); if (target) { e.preventDefault(); const nickname = target.dataset.nickname; headerInput.value = nickname; mainInput.value = nickname; fetchStats(); } });
    
    window.addEventListener('scroll', () => {
        mainHeader.classList.toggle('scrolled', window.scrollY > 10);
    });

    let resizeTimer;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            if (!leaderboardOutput.classList.contains('hidden') && currentLeaderboardState.data.length > 0) {
                renderRankings(currentLeaderboardState.data, true, currentLeaderboardState.isLastPage);
            }
        }, 250);
    });

    displayRandomTeam();
});
