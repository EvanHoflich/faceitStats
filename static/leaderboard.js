document.addEventListener('DOMContentLoaded', () => {
    // --- Particle.js Configuration ---
    tsParticles.load("tsparticles", {
        fullScreen: { enable: true, zIndex: -1 },
        particles: {
            number: { value: 60, density: { enable: true, area: 800 } },
            color: { value: "#ffffff" }, shape: { type: "circle" }, opacity: { value: 0.3 },
            size: { value: 2, random: { enable: true, minimumValue: 1 } },
            links: { enable: true, distance: 120, color: "#ffffff", opacity: 0.2, width: 1 },
            move: { enable: true, speed: 1, direction: "none", outModes: { default: "out" } }
        },
        detectRetina: true
    });

    const mainHeader = document.getElementById('main-header');
    window.addEventListener('scroll', () => {
        if (window.scrollY > 10) {
            mainHeader.classList.add('scrolled');
        } else {
            mainHeader.classList.remove('scrolled');
        }
    }, { passive: true });

    // --- Leaderboard Logic ---
    const leaderboardView = document.getElementById('leaderboard-view');
    const REGIONS = ['EU', 'NA', 'SA', 'OCE', 'SEA'];

    async function fetchLeaderboardData(region) {
        const url = `http://127.0.0.1:8000/leaderboard/${region}`;
        try {
            const response = await fetch(url);
            if (!response.ok) {
                const errData = await response.json().catch(() => null);
                throw new Error(errData?.detail || `Could not load ${region} leaderboard.`);
            }
            const data = await response.json();
            return data.items || []; // Faceit API wraps players in an 'items' array
        } catch (error) {
            console.error("Leaderboard fetch error:", error);
            throw error;
        }
    }

    function renderLeaderboard(players, region) {
        const tableContainer = leaderboardView.querySelector('.leaderboard-table-wrapper');
        if (!tableContainer) return;

        if (!players || players.length === 0) {
            tableContainer.innerHTML = `<p style="text-align:center; padding: 2rem;">No players found for ${region} region.</p>`;
            return;
        }

        const tableBodyHTML = players.map(player => `
            <tr>
                <td>${player.position}</td>
                <td>
                    <a href="index.html?nickname=${player.nickname}" class="player-cell-link">
                        <div class="player-cell">
                            <img src="${player.avatar || 'static/user.jpg'}" alt="${player.nickname} avatar" class="leaderboard-avatar" onerror="this.onerror=null;this.src='static/user.jpg';">
                            <div class="player-name-group">
                                <img src="static/flags/${player.country.toLowerCase()}.png" alt="${player.country} flag" class="flag-img" onerror="this.onerror=null;this.src='static/flags/un.png';">
                                <span class="player-name">${player.nickname}</span>
                            </div>
                        </div>
                    </a>
                </td>
                <td>${player.faceit_elo.toLocaleString('en-US')}</td>
                <td><img src="static/level${player.game_skill_level}.svg" class="level-icon-table" alt="Level ${player.game_skill_level}"></td>
                <td>${player.wins.toLocaleString('en-US')}</td>
            </tr>
        `).join('');

        tableContainer.innerHTML = `
            <table class="leaderboard-table">
                <thead>
                    <tr>
                        <th>#</th>
                        <th>Player</th>
                        <th>Elo</th>
                        <th>Level</th>
                        <th>Wins</th>
                    </tr>
                </thead>
                <tbody>${tableBodyHTML}</tbody>
            </table>
        `;
    }

    async function handleRegionSelect(region) {
        const tableContainer = leaderboardView.querySelector('.leaderboard-table-wrapper');
        const regionButtons = leaderboardView.querySelectorAll('.region-selectors button');

        regionButtons.forEach(btn => btn.classList.toggle('active', btn.dataset.region === region));

        if (tableContainer) {
            tableContainer.innerHTML = '<div class="spinner-wrapper"><div class="spinner"></div></div>';
        }

        try {
            const players = await fetchLeaderboardData(region);
            renderLeaderboard(players, region);
        } catch (error) {
            if (tableContainer) {
                tableContainer.innerHTML = `<p style="color: #f55; text-align:center; padding: 2rem;">${error.message}</p>`;
            }
        }
    }

    function initializeLeaderboard() {
        const regionButtonsHTML = REGIONS.map(r =>
            `<button class="region-btn ${r === 'EU' ? 'active' : ''}" data-region="${r}">${r}</button>`
        ).join('');

        leaderboardView.innerHTML = `
            <div class="leaderboard-header">
                <h2 class="leaderboard-title">Top 100 Players - CS2</h2>
                <div class="region-selectors">${regionButtonsHTML}</div>
            </div>
            <div class="leaderboard-table-wrapper">
                <div class="spinner-wrapper"><div class="spinner"></div></div>
            </div>
        `;

        leaderboardView.querySelector('.region-selectors').addEventListener('click', e => {
            if (e.target.tagName === 'BUTTON') {
                const region = e.target.dataset.region;
                if (region) handleRegionSelect(region);
            }
        });

        handleRegionSelect('EU'); // Initial fetch for the default region
    }

    // --- Start the leaderboard initialization ---
    initializeLeaderboard();
});