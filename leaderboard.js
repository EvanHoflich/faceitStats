document.addEventListener('DOMContentLoaded', () => {
    // Particle background configuration
    tsParticles.load("tsparticles", {
        fpsLimit: 60,
        particles: {
            number: { value: 50, density: { enable: true, value_area: 800 } },
            color: { value: "#4a5568" },
            shape: { type: "circle" },
            opacity: { value: 0.3, random: true, anim: { enable: true, speed: 1, opacity_min: 0.1, sync: false } },
            size: { value: 2, random: true, anim: { enable: false } },
            line_linked: { enable: true, distance: 150, color: "#4a5568", opacity: 0.2, width: 1 },
            move: { enable: true, speed: 1, direction: "none", random: false, straight: false, out_mode: "out", bounce: false },
        },
        interactivity: { detect_on: "canvas", events: { onhover: { enable: true, mode: "grab" }, onclick: { enable: false }, resize: true }, modes: { grab: { distance: 140, line_opacity: 0.5 } } },
        retina_detect: true,
    });
    
    const leaderboardContainer = document.getElementById('leaderboard-container');
    const spinner = document.getElementById('leaderboard-spinner');
    const regionButtons = document.querySelectorAll('.region-btn');
    const pageTitle = document.querySelector('.page-title');

    const fetchAndRenderLeaderboard = async (region = 'EU') => {
        spinner.style.display = 'flex';
        leaderboardContainer.innerHTML = '';
        pageTitle.textContent = `Top 100 Players - ${region.toUpperCase()}`;

        try {
            const response = await fetch(`/api/leaderboard/${region}`);
            if (!response.ok) {
                throw new Error(`Failed to load leaderboard. Status: ${response.status}`);
            }
            const players = await response.json();
            renderLeaderboard(players);

        } catch (error) {
            leaderboardContainer.innerHTML = `<p class="error-message">${error.message}</p>`;
        } finally {
            spinner.style.display = 'none';
        }
    };

    const renderLeaderboard = (players) => {
        if (!players || players.length === 0) {
            leaderboardContainer.innerHTML = '<p>Leaderboard is currently empty.</p>';
            return;
        }

        const table = document.createElement('table');
        table.className = 'leaderboard-table';

        table.innerHTML = `
            <thead>
                <tr>
                    <th class="rank-col">#</th>
                    <th class="player-col">Player</th>
                    <th class="elo-col">ELO</th>
                    <th class="level-col">Level</th>
                    <th class="wins-col">Wins</th>
                </tr>
            </thead>
            <tbody>
                ${players.map(player => `
                    <tr>
                        <td class="rank-col" data-label="#">${player.position}</td>
                        <td class="player-col" data-label="Player">
                            <a href="https://www.faceit.com/en/players/${player.nickname}" target="_blank" rel="noopener noreferrer" class="leaderboard-player-link">
                                <img src="${player.avatar || '/static/user.jpg'}" alt="${player.nickname}" class="leaderboard-avatar" onerror="this.onerror=null;this.src='/static/user.jpg';">
                                <div class="player-name-country">
                                    <span class="player-name">${player.nickname}</span>
                                    <img src="/static/flags/${player.country.toLowerCase()}.png" alt="${player.country}" class="country-flag" onerror="this.style.display='none'">
                                </div>
                            </a>
                        </td>
                        <td class="elo-col" data-label="ELO">${player.faceit_elo}</td>
                        <td class="level-col" data-label="Level">
                            <img src="/static/level${player.game_skill_level}.svg" alt="Level ${player.game_skill_level}" class="leaderboard-level-icon">
                        </td>
                        <td class="wins-col" data-label="Wins">${player.wins}</td>
                    </tr>
                `).join('')}
            </tbody>
        `;
        leaderboardContainer.appendChild(table);
    };

    regionButtons.forEach(button => {
        button.addEventListener('click', () => {
            const activeBtn = document.querySelector('.region-btn.active');
            if(activeBtn) activeBtn.classList.remove('active');
            button.classList.add('active');
            fetchAndRenderLeaderboard(button.dataset.region);
        });
    });

    // Initial load
    fetchAndRenderLeaderboard('EU');
});
