document.addEventListener('DOMContentLoaded', () => {
    const originalTitle = document.title;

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
        const imageUrls = [ 'static/user.jpg', 'static/maps/unknown.png', 'static/maps/icons/unknown_icon.webp', 'static/flags/un.png', 'static/steam.svg', 'static/faceit.svg', 'static/globe.svg', 'static/crosshair.png', 'static/headshot.png', 'static/trophy2.png', 'static/fire.png' ];
        for (let i = 0; i <= 10; i++) { imageUrls.push(`static/level${i}.svg`); }
        imageUrls.forEach(src => { const img = new Image(); img.src = src; });
    }

    preloadImages();

	const headerTitles = document.querySelectorAll('.header-title');
	const mainInput = document.getElementById('nickname');
	const headerInput = document.getElementById('header-nickname');

	function updateResponsiveElements() {
		const is600 = window.innerWidth <= 600;
		const is450 = window.innerWidth <= 450;
		const newTitle = is450 ? 'FS.gg' : 'FaceitStats.gg';
		headerTitles.forEach((title) => { if (title.closest('#main-header')) { title.textContent = newTitle; } });
		mainInput.placeholder = is600 ? 'Nickname' : 'Your faceit nickname';
		headerInput.placeholder = is600 ? 'Player...' : 'Search a player...';
	}

	tsParticles.load('tsparticles', { fullScreen: { enable: true, zIndex: 0 }, particles: { number: { value: 80, density: { enable: true, area: 800 } }, color: { value: '#ffffff' }, shape: { type: 'circle' }, opacity: { value: 0.3 }, size: { value: 2, random: { enable: true, minimumValue: 1 } }, links: { enable: true, distance: 120, color: '#ffffff', opacity: 0.2, width: 1, }, move: { enable: true, speed: 1, direction: 'none', random: false, straight: false, outModes: { default: 'out' }, }, }, detectRetina: true, background: { color: 'transparent' }, });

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
        const timestampEl = document.getElementById('leaderboard-timestamp');
        if (timestampEl && lastUpdatedTimestamp) {
            timestampEl.textContent = formatTimeAgo(lastUpdatedTimestamp);
            timestampEl.classList.remove('hidden');
        } else if (timestampEl) {
            timestampEl.classList.add('hidden');
        }
    }
    
    function startTimestampUpdates() {
        if (timestampIntervalId) clearInterval(timestampIntervalId);
        updateTimestampDisplay();
        timestampIntervalId = setInterval(updateTimestampDisplay, 30000);
    }

    function stopTimestampUpdates() {
        if (timestampIntervalId) clearInterval(timestampIntervalId);
        const timestampEl = document.getElementById('leaderboard-timestamp');
        if (timestampEl) timestampEl.classList.add('hidden');
    }

	const LEVEL_GRADIENTS = { 0: 'linear-gradient(90deg, #718096, #5a6473)', 1: 'linear-gradient(90deg, #d3d3d3, #b0b0b0)', 2: 'linear-gradient(90deg, #71c474, #1cdc05)', 3: 'linear-gradient(90deg, #71c474, #1cdc05)', 4: 'linear-gradient(90deg, #fcec5c, #faca04)', 5: 'linear-gradient(90deg, #fcec5c, #faca04)', 6: 'linear-gradient(90deg, #fcec5c, #faca04)', 7: 'linear-gradient(90deg, #fcec5c, #faca04)', 8: 'linear-gradient(90deg, #f58544, #fa630c)', 9: 'linear-gradient(90deg, #f58a4c, #fa630c)', 10: 'linear-gradient(90deg, #de4646, #fc1c04)', };
	const TEAMS = [ { name: 'Team Vitality', players: [ { name: 'ZywOo', nickname: 'ZywOo' }, { name: 'apEX', nickname: 'apEX' }, { name: 'flameZ', nickname: 'flameZ-' }, { name: 'mezii', nickname: 'mezii--' }, { name: 'ropz', nickname: 'ropz' }, ], }, { name: 'FaZe Clan', players: [ { name: 'karrigan', nickname: 'karrigan' }, { name: 's1mple', nickname: 's1mple' }, { name: 'frozen', nickname: 'frozen_-' }, { name: 'rain', nickname: 'rain' }, { name: 'elige', nickname: 'EliGE' }, ], }, { name: 'Team Spirit', players: [ { name: 'chopper', nickname: 'Chopperis' }, { name: 'magixx', nickname: '-MagiX' }, { name: 'donk', nickname: 'donk666' }, { name: 'zont1x', nickname: 'zont1x' }, { name: 'sh1ro', nickname: 'sh1ro' }, ], }, ];
	const API_BASE_URL = 'https://faceit-stats-api.onrender.com';
	const INITIAL_DISPLAY_LIMIT = 100;

	let resultsAreVisible = false;
	let currentLeaderboardState = { region: 'EU', limit: INITIAL_DISPLAY_LIMIT, offset: 0, data: [], isLoading: false, };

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
	const showErrorMessage = (message) => { errorMessageEl.textContent = message; errorMessageEl.style.color = '#f87171'; };

	function setupResultsView() {
		if (resultsAreVisible) return;
		document.body.classList.add('results-shown');
		mainHeader.classList.remove('hidden');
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
			if (!leaderboardOutput.dataset.initialized) { // MODIFIED: Check output div
				handleRegionClick(currentLeaderboardState.region);
			} else {
                startTimestampUpdates();
            }
		}
	}

    // MODIFIED: This function now builds the entire leaderboard page structure
    // inside the #leaderboard-output div, which is a better container for our layout.
	function buildLeaderboardShell(region) {
        const regions = ['EU', 'NA', 'SA', 'OCE', 'SEA', 'All'];
        const displayRegionName = { All: 'All Regions', EU: 'Europe', NA: 'North America', SA: 'South America', OCE: 'Oceania', SEA: 'Southeast Asia' }[region] || region.toUpperCase();
        
        leaderboardOutput.innerHTML = `
            <div class="leaderboard-header">
                <h2 class="leaderboard-title">${`Top 100 ${sanitizeHTML(displayRegionName)}`}</h2>
                <div id="leaderboard-timestamp" class="leaderboard-timestamp hidden"></div>
            </div>
            <div class="region-selector-container" id="region-selector">
                ${regions.map((r) =>`<button class="region-selector-btn ${r === region ? 'active' : ''}" data-region="${r}">${r}</button>`).join('')}
            </div>
            <div class="leaderboard-table-container">
                <div class="spinner-wrapper"><div class="details-spinner"></div></div>
            </div>`;
        
        document.getElementById('region-selector').addEventListener('click', (e) => {
			if (e.target.matches('.region-selector-btn')) {
				handleRegionClick(e.target.dataset.region);
			}
		});
    }

	function handleRegionClick(region) {
		showErrorMessage('');
		currentLeaderboardState = { region, limit: INITIAL_DISPLAY_LIMIT, offset: 0, data: [], isLoading: false };
		buildLeaderboardShell(region); // Build the page structure
		fetchRankings(true);
	}

	async function fetchRankings(isNewFetch = false) {
		if (currentLeaderboardState.isLoading) return;
		currentLeaderboardState.isLoading = true;

        const tableContainer = leaderboardOutput.querySelector('.leaderboard-table-container');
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

			if (isNewFetch) {
				currentLeaderboardState.data = newPlayers;
			} else {
				currentLeaderboardState.data.push(...newPlayers);
			}
			renderRankings(newPlayers, isNewFetch, newPlayers.length < limit);
			currentLeaderboardState.offset += newPlayers.length;
			leaderboardOutput.dataset.initialized = 'true';
		} catch (error) {
			tableContainer.innerHTML = '<p style="text-align:center; padding: 2rem;">Could not load leaderboard data.</p>';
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

	function renderRankings(playersToAdd, isNew, isLastPage) {
        const tableContainer = leaderboardOutput.querySelector('.leaderboard-table-container');
		let tbody;
		if (isNew) {
			tableContainer.innerHTML = `<div class="leaderboard-container"><div class="leaderboard-table-wrapper"><table class="leaderboard-table"><thead><tr><th>#</th><th>Week Change</th><th>Player</th><th>Level</th><th>Elo</th><th>Wins</th></tr></thead><tbody></tbody></table></div></div>`;
		}
		tbody = tableContainer.querySelector('tbody');
		if (!tbody) return;

		if (isNew && playersToAdd.length === 0) {
			tableContainer.innerHTML = '<p style="text-align:center; padding: 2rem;">No players found for this region.</p>';
			return;
		}

		playersToAdd.forEach((player) => {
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
    
    // ... (The rest of your JavaScript file remains unchanged)
    // ... (paste the rest of your functions like createAvatarWithLevelIcon, fetchStats, etc., here)

    // --- Initial Setup and Event Listeners ---
	updateResponsiveElements();
	window.addEventListener('resize', updateResponsiveElements);
	tabsContainer.addEventListener('click', (e) => { if (e.target.matches('.tab-button')) showView(e.target.dataset.view); });
	fetchBtn.addEventListener('click', fetchStats);
	headerFetchBtn.addEventListener('click', fetchStats);
	mainInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fetchStats(); } });
	headerInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fetchStats(); } });
	featuredPlayersContainer.addEventListener('click', (e) => { if (e.target.matches('a[data-nickname]')) { e.preventDefault(); mainInput.value = e.target.dataset.nickname; fetchStats(); } });
	errorMessageEl.addEventListener('click', (e) => { const target = e.target.closest('.suggestion-link'); if (target) { e.preventDefault(); const nickname = target.dataset.nickname; headerInput.value = nickname; mainInput.value = nickname; fetchStats(); } });
	window.addEventListener('scroll', () => { mainHeader.classList.toggle('scrolled', window.scrollY > 10 || resultsAreVisible); });
	displayRandomTeam();
});
