document.addEventListener('DOMContentLoaded', () => { 
    // --- MODIFIED: Updated responsive element selection and logic --- 
    const headerTitles = document.querySelectorAll('.header-title'); 
    const mainInput = document.getElementById('nickname'); 
    const headerInput = document.getElementById('header-nickname'); 

    function updateResponsiveElements() { 
        const is600 = window.innerWidth <= 600; 
        const is450 = window.innerWidth <= 450; 

        // Update header title based on the new, narrower breakpoint 
        const newTitle = is450 ? 'FS.gg' : 'FaceitStats.gg'; 
        headerTitles.forEach((title) => { 
            // Ensure we're only changing the title in the sticky header 
            if (title.closest('#main-header')) { 
                title.textContent = newTitle; 
            } 
        }); 

        // Update input placeholders (this logic remains the same) 
        mainInput.placeholder = is600 ? 'Nickname' : 'Your faceit nickname'; 
        headerInput.placeholder = is600 ? 'Player...' : 'Search a player...'; 
    } 

    // --- Particle.js Configuration --- 
    tsParticles.load('tsparticles', { 
        fullScreen: { enable: true, zIndex: 0 }, 
        particles: { 
            number: { value: 80, density: { enable: true, area: 800 } }, 
            color: { value: '#ffffff' }, 
            shape: { type: 'circle' }, 
            opacity: { value: 0.3 }, 
            size: { value: 2, random: { enable: true, minimumValue: 1 } }, 
            links: { 
                enable: true, 
                distance: 120, 
                color: '#ffffff', 
                opacity: 0.2, 
                width: 1, 
            }, 
            move: { 
                enable: true, 
                speed: 1, 
                direction: 'none', 
                random: false, 
                straight: false, 
                outModes: { default: 'out' }, 
            }, 
        }, 
        detectRetina: true, 
        background: { color: 'transparent' }, 
    }); 

    // --- Constants & Global State --- 
    const LEVEL_COLORS = { 
        0: '#718096', 
        1: '#b0b0b0', 
        2: '#1cdc05', 
        3: '#1cdc05', 
        4: '#faca04', 
        5: '#faca04', 
        6: '#faca04', 
        7: '#faca04', 
        8: '#fa630c', 
        9: '#fa630c', 
        10: '#fc1c04', 
    }; 
    const LEVEL_GRADIENTS = { 
        0: 'linear-gradient(90deg, #718096, #5a6473)', 
        1: 'linear-gradient(90deg, #d3d3d3, #b0b0b0)', 
        2: 'linear-gradient(90deg, #71c474, #1cdc05)', 
        3: 'linear-gradient(90deg, #71c474, #1cdc05)', 
        4: 'linear-gradient(90deg, #fcec5c, #faca04)', 
        5: 'linear-gradient(90deg, #fcec5c, #faca04)', 
        6: 'linear-gradient(90deg, #fcec5c, #faca04)', 
        7: 'linear-gradient(90deg, #fcec5c, #faca04)', 
        8: 'linear-gradient(90deg, #f58544, #fa630c)', 
        9: 'linear-gradient(90deg, #f58a4c, #fa630c)', 
        10: 'linear-gradient(90deg, #de4646, #fc1c04)', 
    }; 
    const TEAMS = [ 
        { 
            name: 'Team Vitality', 
            players: [ 
                { name: 'ZywOo', nickname: 'ZywOo' }, 
                { name: 'apEX', nickname: 'apEX' }, 
                { name: 'flameZ', nickname: 'flameZ-' }, 
                { name: 'mezii', nickname: 'mezii--' }, 
                { name: 'ropz', nickname: 'ropz' }, 
            ], 
        }, 
        { 
            name: 'FaZe Clan', 
            players: [ 
                { name: 'karrigan', nickname: 'karrigan' }, 
                { name: 's1mple', nickname: 's1mple' }, 
                { name: 'frozen', nickname: 'frozen_-' }, 
                { name: 'rain', nickname: 'rain' }, 
                { name: 'elige', nickname: 'EliGE' }, 
            ], 
        }, 
        { 
            name: 'Team Spirit', 
            players: [ 
                { name: 'chopper', nickname: 'Chopperis' }, 
                { name: 'magixx', nickname: '-MagiX' }, 
                { name: 'donk', nickname: 'donk666' }, 
                { name: 'zont1x', nickname: 'zont1x' }, 
                { name: 'sh1ro', nickname: 'sh1ro' }, 
            ], 
        }, 
        { 
            name: 'MOUZ', 
            players: [ 
                { name: 'Brollan', nickname: 'Brollan' }, 
                { name: 'torzsi', nickname: 'torzsi' }, 
                { name: 'spinx', nickname: 'Spinx' }, 
                { name: 'Jimpphat', nickname: 'Jimpphat' }, 
                { name: 'xertioN', nickname: 'xertioN' }, 
            ], 
        }, 
        { 
            name: 'Natus Vincere (NAVI)', 
            players: [ 
                { name: 'Aleksib', nickname: 'Aleksib' }, 
                { name: 'jL', nickname: 'jL-' }, 
                { name: 'iM', nickname: '-iM' }, 
                { name: 'b1t', nickname: 'b1t' }, 
                { name: 'w0nderful', nickname: 'w0nderful' }, 
            ], 
        }, 
        { 
            name: 'G2 Esports', 
            players: [ 
                { name: 'Snax', nickname: 'Snax' }, 
                { name: 'huNter-', nickname: 'hNt-' }, 
                { name: 'malbsMd', nickname: 'malbsMd' }, 
                { name: 'hades', nickname: 'hades--' }, 
                { name: 'HeavyGod', nickname: 'HeavyGod' }, 
            ], 
        }, 
    ]; 
    const API_BASE_URL = 'https://faceit-stats-api.onrender.com'; 
    const INITIAL_DISPLAY_LIMIT = 100; 

    let resultsAreVisible = false; 
    let currentLeaderboardState = { 
        region: 'EU', 
        limit: INITIAL_DISPLAY_LIMIT, 
        offset: 0, 
        data: [], 
        isLoading: false, 
    }; 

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
    let leaderboardTitleText; 

    const safeStat = (value, fallback = 'N/A') => 
        value !== null && value !== undefined ? value : fallback; 

    const formatNumber = (num) => { 
        const parsedNum = parseFloat(num); 
        return !isNaN(parsedNum) ? parsedNum.toLocaleString('en-US') : 'N/A'; 
    }; 
    const showErrorMessage = (message) => { 
        errorMessageEl.textContent = message; 
        errorMessageEl.style.color = '#f87171'; 
    }; 

    function setupResultsView() { 
        if (resultsAreVisible) return; 
        document.body.classList.add('results-shown'); 
        mainHeader.classList.remove('hidden'); 
        headerTabsContainer.appendChild(tabsContainer); 
        resultsAreVisible = true; 
    } 

    function showView(viewId) { 
        errorMessageEl.textContent = ''; 

        document.body.classList.remove( 
            'player-search-active', 
            'leaderboard-active' 
        ); 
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
                playerSearchView.classList.remove('hidden'); 
                featuredPlayersContainer.classList.remove('hidden'); 
            } else { 
                playerSearchView.classList.add('hidden'); 
                featuredPlayersContainer.classList.add('hidden'); 
            } 
        } else if (viewId === 'leaderboard-view') { 
            setupResultsView(); 
            playerOutput.classList.add('hidden'); 
            playerSearchView.classList.add('hidden'); 
            featuredPlayersContainer.classList.add('hidden'); 
            leaderboardOutput.classList.remove('hidden'); 
            leaderboardView.classList.remove('hidden'); 

            if (!leaderboardView.dataset.initialized) { 
                handleRegionClick(currentLeaderboardState.region); 
            } 
        } 
    } 

    function setupLeaderboardControls() { 
        const regions = ['EU', 'NA', 'SA', 'OCE', 'SEA', 'All']; 
        leaderboardView.innerHTML = ` 
            <div class="leaderboard-header"> 
                <h2 class="leaderboard-title" id="leaderboard-title-text">Top 100 Europe</h2> 
                <div class="region-selector-container" id="region-selector"> 
                    ${regions 
                        .map( 
                            (r) => 
                                `<button class="region-selector-btn ${ 
                                    r === currentLeaderboardState.region ? 'active' : '' 
                                }" data-region="${r}">${r}</button>` 
                        ) 
                        .join('')} 
                </div> 
            </div> 
        `; 
        leaderboardTitleText = document.getElementById('leaderboard-title-text'); 

        const regionSelector = document.getElementById('region-selector'); 

        regionSelector.addEventListener('click', (e) => { 
            if (e.target.matches('.region-selector-btn')) { 
                const region = e.target.dataset.region; 
                handleRegionClick(region); 
            } 
        }); 
    } 

    function handleRegionClick(region) { 
        showErrorMessage(''); 
        
        const regionSelector = document.getElementById('region-selector'); 
        if (regionSelector) { 
            regionSelector.querySelectorAll('.region-selector-btn').forEach((btn) => { 
                btn.classList.toggle('active', btn.dataset.region === region); 
            }); 
        } 

        if (leaderboardTitleText) { 
            const displayRegionName = 
                { 
                    All: 'All Regions', 
                    EU: 'Europe', 
                    NA: 'North America', 
                    SA: 'South America', 
                    OCE: 'Oceania', 
                    SEA: 'Southeast Asia', 
                }[region] || region.toUpperCase(); 
            leaderboardTitleText.textContent = `Top 100 ${displayRegionName}`; 
        } 

        currentLeaderboardState = { 
            region: region, 
            limit: INITIAL_DISPLAY_LIMIT, 
            offset: 0, 
            data: [], 
            isLoading: false, 
        }; 

        leaderboardView.dataset.initialized = ''; 
        fetchRankings(true); 
    } 

    async function fetchRankings(isNewFetch = false) { 
        if (currentLeaderboardState.isLoading) return; 
        currentLeaderboardState.isLoading = true; 

        const showMoreBtn = leaderboardOutput.querySelector('.show-more-btn'); 

        if (isNewFetch) { 
            leaderboardOutput.innerHTML = `<div class="spinner-wrapper"><div class="details-spinner"></div></div>`; 
        } else { 
            if (showMoreBtn) { 
                showMoreBtn.disabled = true; 
                showMoreBtn.innerHTML = `<span class="button-spinner"></span> Loading...`; 
            } 
        } 

        try { 
            const { region, limit, offset } = currentLeaderboardState; 
            const response = await fetch(`${API_BASE_URL}/rankings/games/cs2/regions/${region}?limit=${limit}&offset=${offset}`); 

            if (!response.ok) { 
                if (response.status === 429) { 
                    showErrorMessage("You are making too many requests. Please wait a moment."); 
                } else { 
                    const errorData = await response.json().catch(() => ({ detail: "Could not parse server error." })); 
                    showErrorMessage(errorData.detail); 
                } 
                leaderboardOutput.innerHTML = ''; 
                leaderboardView.dataset.initialized = ''; 
                return; 
            } 

            const newPlayers = await response.json(); 

            if (isNewFetch) { 
                currentLeaderboardState.data = newPlayers; 
                renderRankings(newPlayers, true, newPlayers.length < limit); 
            } else { 
                currentLeaderboardState.data.push(...newPlayers); 
                renderRankings(newPlayers, false, newPlayers.length < limit); 
            } 

            currentLeaderboardState.offset += newPlayers.length; 
            leaderboardView.dataset.initialized = 'true'; 

        } catch (error) { 
            leaderboardOutput.innerHTML = ''; 
            showErrorMessage("Failed to connect to server. Please check your connection and ensure the server is running."); 
            leaderboardView.dataset.initialized = ''; 
        } finally { 
            currentLeaderboardState.isLoading = false; 
            const finalShowMoreBtn = leaderboardOutput.querySelector('.show-more-btn'); 
            if (finalShowMoreBtn) { 
                finalShowMoreBtn.disabled = false; 
                finalShowMoreBtn.innerHTML = 'Show More'; 
            } 
        } 
    } 

    function createRankIconHTML( 
        globalPosition, 
        regionalPosition, 
        regionCode, 
        isAllTab 
    ) { 
        if (!regionalPosition || regionalPosition > 500) return ''; 

        let rankClass = 'rank-standard'; 
        let rankText = `#${regionalPosition}`; 
        let regionText = ''; 

        if (regionalPosition === 1) { 
            rankClass = 'rank-1'; 
        } else if (regionalPosition === 2) { 
            rankClass = 'rank-2'; 
        } else if (regionalPosition === 3) { 
            rankClass = 'rank-3'; 
        } else if (regionalPosition > 3 && regionalPosition <= 500) { 
            rankClass = 'rank-standard'; 
        } 

        if (isAllTab && regionalPosition <= 500) { 
            regionText = ` <span class="rank-badge-region">(${regionCode.toUpperCase()})</span>`; 
        } 

        return ` 
            <div class="rank-badge-container ${rankClass}" title="Rank ${regionalPosition} in ${regionCode}"> 
                <span class="rank-badge-text">${rankText}${regionText}</span> 
                <svg class="rank-badge-icon" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"> 
                    <g> 
                        <path class="badge-icon-background" d="M12 24c6.627 0 12-5.373 12-12S18.627 0 12 0 0 5.373 0 12s5.373 12 12 12"></path> 
                        <path class="badge-icon-wreath" d="M7.042 6.773a10 10 0 00-1.297-.375l-.008-.008c-.15-.442-.255-.885-.352-1.365a9.5 9.5 0 012.1-1.515 10 10 0 00-.023 1.41c.405.21.803.458 1.155.713-.57.307-1.102.69-1.575 1.14m11.213-.375c.15-.443.255-.885.353-1.365a9.5 9.5 0 00-2.1-1.515c.037.487.052.945.022 1.41-.405.21-.795.457-1.155.712a7 7 0 011.575 1.14c.413-.15.855-.285 1.297-.375zM20.85 8.28c-.27.39-.555.758-.87 1.103-.442-.09-.9-.15-1.343-.173a7.2 7.2 0 00-.99-1.672 9 9 0 011.343-.195c.21-.413.383-.84.54-1.298.54.683.982 1.433 1.32 2.235m-.487 4.53a11 11 0 001.237-.667 9.6 9.6 0 00-.308-2.573q-.482.529-1.02.968a9 9 0 00-1.304-.368c.165.63.24 1.283.232 1.935q.587.304 1.163.698zm.36 3.18a10 10 0 01-1.388.113 9 9 0 00-.788-1.11 7 7 0 00.555-1.86c.368.255.728.54 1.05.855a8 8 0 001.32-.48 9.3 9.3 0 01-.75 2.482zm-2.333 3.173c-.458-.12-.9-.278-1.328-.465v.007a8 8 0 00-.27-1.327c.503-.42.908-.938 1.268-1.478.247.39.427.78.615 1.208.45.052.937.104 1.402.09-.48.72-1.027 1.402-1.687 1.965M7.207 17.37a8 8 0 00-.27 1.328v-.008q-.641.284-1.327.465c-.66-.563-1.208-1.245-1.688-1.965.465.015.953-.03 1.403-.09.187-.428.367-.818.615-1.208.36.54.772 1.058 1.267 1.478m-2.535-1.267c.233-.39.51-.773.788-1.11a6.5 6.5 0 01-.555-1.86 8 8 0 00-1.05.855 9 9 0 01-1.32-.48c.12.862.39 1.695.75 2.482.477.067.925.112 1.387.113m.128-3.99c-.382.195-.772.435-1.162.697v.008A13 13 0 012.4 12.15a9.6 9.6 0 01.308-2.572q.482.529 1.02.967c.427-.157.87-.277 1.305-.367a7 7 0 00-.233 1.935m-.78-2.73c.442-.098.9-.15 1.342-.173a7.2 7.2 0 01.99-1.672 10 10 0 00-1.342-.195 10 10 0 01-.54-1.298A9.6 9.6 0 003.15 8.28c.27.398.555.765.87 1.103m9.02 11.536l1.345.52-.27.699L12 21.321l-2.115.817-.27-.7 1.345-.52L7.807 19.7l.27.7L12 20.517 15.923 19l.27.7zm2.004-12.781c.033-.05.114-.033.114.033v6.76c0 .033-.098.082-.146.066-.663-.26-1.49-.588-2.391-.945a586 586 0 00-6.041-2.37c-.066-.032-.033-.131.048-.131h6.251c.379-.623.8-1.28 1.402-2.22z"></path> 
                    </g> 
                </svg> 
            </div> 
        `; 
    } 

    function renderRankings(playersToAdd, isNew, isLastPage) { 
        let tbody; 
        if (isNew) { 
            leaderboardOutput.innerHTML = ` 
                <div class="leaderboard-container"> 
                    <div class="leaderboard-table-wrapper"> 
                        <table class="leaderboard-table"> 
                            <thead> 
                                <tr> 
                                    <th>#</th> 
                                    <th>Week Change</th> 
                                    <th>Player</th> 
                                    <th>Level</th> 
                                    <th>Elo</th> 
                                    <th>Wins</th> 
                                </tr> 
                            </thead> 
                            <tbody></tbody> 
                        </table> 
                    </div> 
                </div> 
            `; 
        } 

        tbody = leaderboardOutput.querySelector('tbody'); 

        if (!tbody) return; 

        if (isNew && playersToAdd.length === 0) { 
            leaderboardOutput.innerHTML = '<p style="text-align:center; padding: 2rem;">No players found for this region.</p>'; 
            return; 
        } 

        const isAllTabActive = currentLeaderboardState.region === 'All'; 

        playersToAdd.forEach((player) => { 
            const row = document.createElement('tr'); 
            row.addEventListener('click', () => { 
                const nicknameLink = row.querySelector('.leaderboard-nickname'); 
                if (nicknameLink) nicknameLink.click(); 
            }); 

            const level = safeStat(player.game_skill_level, 0); 
            const rankIconHTML = createRankIconHTML(player.position, player.original_region_position, player.region_code, isAllTabActive); 

            const steamLink = player.steam_id_64 ? `<a href="https://steamcommunity.com/profiles/${player.steam_id_64}" target="_blank" rel="noopener noreferrer" class="leaderboard-icon-link steam-icon-link" title="View on Steam" onclick="event.stopPropagation()"><img src="static/steam.svg" alt="Steam Profile"></a>` : ''; 
            const faceitLink = `<a href="https://www.faceit.com/en/players/${safeStat(player.nickname)}" target="_blank" rel="noopener noreferrer" class="leaderboard-icon-link faceit-icon-link" title="View on FACEIT" onclick="event.stopPropagation()"><img src="static/faceit.svg" alt="Faceit Profile"></a>`; 
            const iconsHTML = `<div class="leaderboard-icon-links">${faceitLink}${steamLink}</div>`; 

            let weeklyChangeHTML = '<td>-</td>'; 
            const change = player.weekly_change; 

            if (change > 0) { 
                weeklyChangeHTML = `<td class="week-change-up">▲ ${change}</td>`; 
            } else if (change < 0) { 
                weeklyChangeHTML = `<td class="week-change-down">▼ ${Math.abs(change)}</td>`; 
            } 

            row.innerHTML = ` 
                <td>${player.position}</td> 
                ${weeklyChangeHTML} 
                <td> 
                    <div class="leaderboard-player-cell"> 
                        <img src="${safeStat(player.avatar, 'static/user.jpg')}" alt="${safeStat(player.nickname)}" class="leaderboard-avatar" onerror="this.src='static/user.jpg';"> 
                        <img src="static/flags/${safeStat(player.country, 'un').toLowerCase()}.png" class="flag-img" alt="${safeStat(player.country)}" onerror="this.src='static/flags/un.png';"> 
                        <div class="leaderboard-nickname-group"> 
                            <a href="#" class="leaderboard-nickname" data-nickname="${safeStat(player.nickname)}">${safeStat(player.nickname)}</a> 
                            ${rankIconHTML} 
                            ${iconsHTML} 
                        </div> 
                    </div> 
                </td> 
                <td><img src="static/level${level}.svg" class="leaderboard-level-icon" alt="Level ${level}" onerror="this.onerror=null; this.src='static/level0.svg';"></td> 
                <td class="leaderboard-elo">${formatNumber(player.faceit_elo)}</td> 
                <td>${formatNumber(player.wins)}</td> 
            `; 
            tbody.appendChild(row); 
        }); 

        addShowMoreButton(isLastPage); 

        tbody.querySelectorAll('.leaderboard-nickname').forEach((link) => { 
            link.addEventListener('click', (e) => { 
                e.preventDefault(); 
                e.stopPropagation(); 
                mainInput.value = ''; 
                headerInput.value = e.target.dataset.nickname; 
                showView('player-search-view'); 
                fetchStats(); 
                window.scrollTo({ top: 0, behavior: 'smooth' }); 
            }); 
        }); 
    } 

    function addShowMoreButton(isLastPage) { 
        let showMoreBtn = leaderboardOutput.querySelector('.show-more-btn'); 
        if (showMoreBtn) showMoreBtn.remove(); 

        if (!isLastPage && currentLeaderboardState.data.length < 300) { 
            showMoreBtn = document.createElement('button'); 
            showMoreBtn.className = 'show-more-btn'; 
            showMoreBtn.textContent = 'Show More'; 
            leaderboardOutput.querySelector('.leaderboard-container').appendChild(showMoreBtn); 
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
        const levelIconSrc = level >= 1 && level <= 10 ? `static/level${level}.svg` : `static/level0.svg`; 
        levelIcon.src = levelIconSrc; 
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
        let eloToNextText = ''; 
        if (safePlayerLevel === 0 || playerElo === null || isNaN(playerElo)) { 
            eloToNextText = 'Unranked or No ELO'; 
        } else if (safePlayerLevel < 10) { 
            const nextLevel = safePlayerLevel + 1; 
            const eloNeeded = eloRanges.find((r) => r.level === nextLevel).min; 
            const eloDiff = eloNeeded - playerElo; 
            eloToNextText = eloDiff > 0 ? `${eloDiff} ELO to Level ${nextLevel}` : `You are Level ${playerLevel}`; 
        } else { 
            eloToNextText = 'Max Level'; 
        } 
        section.innerHTML = ` 
            <div class="progress-info"> 
                <span>Level 1</span> 
                <span class="elo-to-next">${eloToNextText}</span> 
                <span>Level 10</span> 
            </div> 
            <div class="progress-bar-track"> 
                <div class="progress-bar-fill"></div> 
                <div class="player-elo-marker" title="${playerElo !== null && !isNaN(playerElo) ? playerElo + ' ELO' : 'No ELO'}"></div> 
            </div> 
            <div class="level-markers"></div> 
        `; 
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
            marker.className = `level-marker ${range.level === safePlayerLevel ? 'active' : ''} ${(range.level >= 2 && range.level <= 3) || (range.level >= 4 && range.level <= 8) ? 'wrap' : ''}`; 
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
        const observer = new IntersectionObserver((entries) => { 
            entries.forEach((entry) => { 
                if (entry.isIntersecting) { 
                    section.classList.add('is-visible'); 
                    observer.unobserve(entry.target); 
                } 
            }); 
        }, { threshold: 0.5 }); 
        observer.observe(section); 
        return section; 
    } 


    function renderClutchCharts(statsData) { 
        const chartConfigs = [{ canvasId: 'clutchChart1v1', winRate: statsData['1v1 Win Rate'] }, { canvasId: 'clutchChart1v2', winRate: statsData['1v2 Win Rate'] }]; 
        chartConfigs.forEach((config) => { 
            const canvas = document.getElementById(config.canvasId); 
            if (!canvas) return; 
            const canvasWrapper = canvas.parentElement; 
            if (!canvasWrapper) return; 
            canvasWrapper.querySelectorAll('.chart-percentage').forEach((el) => el.remove()); 
            const winPercentage = Math.round(parseFloat(safeStat(config.winRate, 0)) * 100); 
            const percentageText = document.createElement('div'); 
            percentageText.className = 'chart-percentage'; 
            percentageText.textContent = `${winPercentage}%`; 
            canvasWrapper.appendChild(percentageText); 
            new Chart(canvas, { type: 'doughnut', data: { datasets: [{ data: [winPercentage, 100 - winPercentage], backgroundColor: ['#8b5cf6', '#374151'], borderColor: '#1a1a1a', borderWidth: 2, hoverOffset: 4 }] }, options: { responsive: true, maintainAspectRatio: false, cutout: '65%', plugins: { legend: { display: false }, tooltip: { enabled: false } } } }); 
        }); 
    } 

    function renderRecentMatchesTimeline(historyData) { 
        if (!historyData || historyData.length === 0) return document.createDocumentFragment(); 
        const container = document.createElement('div'); 
        container.className = 'timeline-container'; 
        const timeline = document.createElement('div'); 
        timeline.className = 'recent-matches-timeline'; 
        let timelineHTML = ''; 
        historyData.slice(0, 10).reverse().forEach((match) => { 
            const mapName = match.details?.mapName.replace('de_', '') || 'unknown'; 
            timelineHTML += `<a href="https://www.faceit.com/en/cs2/room/${match.matchId}" class="match-point-link" target="_blank" rel="noopener noreferrer" title="View match ${match.matchId} on FACEIT"><img src="static/maps/icons/${mapName}_icon.webp" class="match-point-icon" title="${mapName}" onerror="this.onerror=null;this.src='static/maps/icons/unknown_icon.webp';"><div class="match-point-dot ${match.result.toLowerCase()}"></div></a>`; 
        }); 
        timeline.innerHTML = timelineHTML; 
        container.appendChild(timeline); 
        return container; 
    } 

    function renderNewStats(statsData, mapData, historyData) { 
        const fragment = document.createDocumentFragment(); 
        const container = document.createElement('div'); 
        container.className = 'stats-grid-container'; 

        // --- Overall Lifetime Stats --- 
        const matches = safeStat(statsData.Matches, 0); 
        const wins = safeStat(statsData.Wins, 0); 
        const losses = matches > 0 ? matches - wins : 0; 
        const longestStreak = safeStat(statsData['Longest Win Streak'], 0); 
        const total1v1Wins = formatNumber(safeStat(statsData['Total 1v1 Wins'], 0)); 
        const total1v2Wins = formatNumber(safeStat(statsData['Total 1v2 Wins'], 0)); 
        const recentResultsHTML = historyData.slice(0, 5).reverse().map((match) => `<span class="${match.result.toLowerCase()}-color">${match.result.charAt(0).toUpperCase()}</span>`).join(' '); 

        // --- Recalculated Summary Stats --- 
        let recentWins = 0; 
        let recentLosses = 0; 
        historyData.slice(0, 10).forEach(match => { 
            if (match.result === 'Win') recentWins++; 
            else recentLosses++; 
        }); 

        // Corrected current win streak logic 
        let currentWinStreak = 0; 
        if (historyData && historyData.length > 0) { 
            for (const match of historyData) { // historyData is sorted most recent first 
                if (match.result === 'Win') { 
                    currentWinStreak++; 
                } else { 
                    break; // Stop counting at the first loss 
                } 
            } 
        } 

        // --- Map Stats --- 
        let mapStatsHTML = ''; 
        if (mapData && mapData.length > 0) { 
            const maxMatches = mapData[0].matches; 
            mapData.slice(0, 5).forEach((map) => { 
                const barWidth = maxMatches > 0 ? (map.matches / maxMatches) * 100 : 0; 
                mapStatsHTML += `<div class="map-list-item"><div class="map-list-info"><img src="static/maps/icons/${map.name.toLowerCase()}_icon.webp" alt="${map.name}" class="map-list-icon"><span class="map-list-name">${map.name}</span></div><div class="map-list-bar-container"><div class="map-list-bar-fill" style="width: ${barWidth}%;"></div></div><span class="map-list-matches">${map.matches}</span></div>`; 
            }); 
        } else { 
            mapStatsHTML = '<p style="color: #718096; font-size: 0.9rem; text-align: center; padding-top: 1rem;">No map data available.</p>'; 
        } 

        // --- Updated HTML Structure --- 
        container.innerHTML = ` 
            <div class="stats-row"> 
                <div class="stats-card stats-card-centered"> 
                    <h3 class="stats-card-title">Performance</h3> 
                    <div class="stat-group"> 
                        <p class="stat-main recent-wl-string">${recentResultsHTML || 'N/A'}</p> 
                    </div> 
                    <div class="stat-group"> 
                        <p class="stat-main">${formatNumber(matches)}</p> 
                        <p class="stat-sub">Matches</p> 
                    </div> 
                    <div class="stat-group"> 
                        <p class="stat-main" style="font-size: 1.2rem;">W: ${wins}&nbsp;&nbsp;&nbsp;L: ${losses}</p> 
                        <p class="stat-sub">Longest Streak: ${longestStreak}</p> 
                    </div> 
                </div> 
                <div class="stats-card clutch-card"> 
                    <h3 class="stats-card-title">Clutch Success</h3> 
                    <div class="chart-container-wrapper"> 
                        <div class="chart-container"> 
                            <p class="chart-heading">1v1</p> 
                            <div class="chart-canvas-wrapper"><canvas id="clutchChart1v1"></canvas></div> 
                            <p class="chart-total-wins">${total1v1Wins} Wins</p> 
                        </div> 
                        <div class="chart-container"> 
                            <p class="chart-heading">1v2</p> 
                            <div class="chart-canvas-wrapper"><canvas id="clutchChart1v2"></canvas></div> 
                            <p class="chart-total-wins">${total1v2Wins} Wins</p> 
                        </div> 
                    </div> 
                </div> 
            </div> 
            <div class="stats-row"> 
                <div class="stats-card overall-stats-card"> 
                    <h3 class="stats-card-title">Match Stats</h3> 
                    <div class="summary-stats-container"> 
                        <div class="stat-group-with-icon"> 
                            <img src="static/trophy2.png" class="summary-stat-icon" alt="Recent W/L"> 
                            <div class="stat-text-block"> 
                                <p class="stat-main">${recentWins}W - ${recentLosses}L</p> 
                                <p class="stat-sub">Last 10 Matches</p> 
                            </div> 
                        </div> 
                        <div class="stat-group-with-icon"> 
                            <img src="static/fire.png" class="summary-stat-icon" alt="Win Streak"> 
                            <div class="stat-text-block"> 
                                <p class="stat-main">${currentWinStreak}</p> 
                                <p class="stat-sub">Current Win Streak</p> 
                            </div> 
                        </div> 
                    </div> 
                </div> 
                <div class="stats-card map-stats-card"> 
                    <h3 class="stats-card-title">Most Played Maps</h3> 
                    <div class="map-stats-list">${mapStatsHTML}</div> 
                </div> 
            </div> 
        `; 
        fragment.appendChild(container); 
        return fragment; 
    } 

    function formatRelativeDate(timestamp) { 
        const now = new Date(); 
        const matchDate = new Date(timestamp * 1000); 
        const diffTime = now - matchDate; 
        const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24)); 
        if (diffDays === 0) return 'Today'; 
        if (diffDays === 1) return 'Yesterday'; 
        if (diffDays <= 10) return `${diffDays} days ago`; 
        return matchDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); 
    } 

    const preloadObserver = new IntersectionObserver((entries, observer) => { 
        entries.forEach((entry) => { 
            if (entry.isIntersecting) { 
                const matchRow = entry.target; 
                preloadScoreboardData(matchRow); 
                observer.unobserve(entry.target); 
            } 
        }); 
    }, { rootMargin: '100px' }); 

    async function preloadScoreboardData(matchRow) { 
        if (matchRow.scoreboardData) return; 
        const matchId = matchRow.dataset.matchId; 
        try { 
            const response = await fetch(`${API_BASE_URL}/matches/${matchId}/scoreboard`); 
            if (!response.ok) return; 
            matchRow.scoreboardData = await response.json(); 
        } catch (error) { 
            console.error('Preload failed for match:', matchId, error); 
        } 
    } 

    function renderMatches(matchesWithDetails, listContainer) { 
        matchesWithDetails.forEach((match) => { 
            const details = match.details; 
            if (!details) return; 
            const matchRow = document.createElement('div'); 
            matchRow.className = `match-row ${match.result.toLowerCase()}`; 
            matchRow.dataset.matchId = match.matchId; 
            const mapImageName = details.mapName.replace('de_', ''); 
            const mapDisplayName = details.mapName.replace('de_', ''); /* MODIFIED */ 
            const formattedDate = formatRelativeDate(match.date); 
            const eloChange = match.eloChange ? `(${match.eloChange > 0 ? '+' : ''}${match.eloChange})` : ''; 
            matchRow.innerHTML = `<div class="match-content"><div class="match-header"><div class="match-result-group"><span class="match-result">${match.result}</span><span class="elo-change">${eloChange}</span></div><div class="match-meta"><a href="https://www.faceit.com/en/cs2/room/${match.matchId}" class="matchroom-link" target="_blank" rel="noopener noreferrer" title="View on FACEIT" onclick="event.stopPropagation()"><img src="static/faceit.svg" class="matchroom-icon" alt="Faceit Icon"> Matchroom</a><span class="match-date">${formattedDate}</span></div></div><div class="match-body"><div class="map-info"><img src="static/maps/${mapImageName}.png" alt="${details.mapName}" class="map-image" onerror="this.onerror=null;this.src='static/maps/unknown.png';"><span class="map-name-detail">${mapDisplayName}</span></div><div class="player-perf"><div class="perf-item"><span class="perf-title">K - A - D</span><span class="perf-value">${details.kills} - ${details.assists} - ${details.deaths}</span></div></div></div></div><div class="scoreboard-container"></div>`; 
            listContainer.appendChild(matchRow); 
            matchRow.addEventListener('click', handleMatchClick); 
            preloadObserver.observe(matchRow); 
        }); 
    } 

    async function handleMatchClick(event) { 
        const matchRow = event.currentTarget; 
        const scoreboardContainer = matchRow.querySelector('.scoreboard-container'); 
        const matchId = matchRow.dataset.matchId; 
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
            const response = await fetch(`${API_BASE_URL}/matches/${matchId}/scoreboard`); 
            if (!response.ok) throw new Error('Failed to load scoreboard.'); 
            const data = await response.json(); 
            matchRow.scoreboardData = data; 
            renderScoreboard(data, scoreboardContainer, mainPlayerId); 
        } catch (error) { 
            scoreboardContainer.innerHTML = `<p style="text-align:center; padding: 1rem; color: #f55;">${error.message}</p>`; 
        } 
    } 

    function renderScoreboard(data, container, mainPlayerId) { 
        let scoreboardHTML = ''; 
        data.teams.forEach((team) => { 
            const maxStats = { kills: Math.max(...team.players.map((p) => p.kills)), assists: Math.max(...team.players.map((p) => p.assists)), kdRatio: Math.max(...team.players.map((p) => p.kdRatio)), krRatio: Math.max(...team.players.map((p) => p.krRatio)), hsPercentage: Math.max(...team.players.map((p) => p.hsPercentage)), mvps: Math.max(...team.players.map((p) => p.mvps)), adr: Math.max(...team.players.map((p) => parseFloat(p.adr || 0))) }; 
            const tableRows = team.players.map((player) => { 
                const isTop = { kills: player.kills === maxStats.kills && maxStats.kills > 0, assists: player.assists === maxStats.assists && maxStats.assists > 0, kd: player.kdRatio === maxStats.kdRatio && maxStats.kdRatio > 0, kr: player.krRatio === maxStats.krRatio && maxStats.krRatio > 0, hs: player.hsPercentage === maxStats.hsPercentage && maxStats.hsPercentage > 0, mvps: player.mvps === maxStats.mvps && maxStats.mvps > 0, adr: parseFloat(player.adr || 0).toFixed(1) === maxStats.adr.toFixed(1) && maxStats.adr > 0 }; 
                const stat = (value, isTopStat) => isTopStat ? `<span class="top-stat">${value}</span>` : value; 
                const isMainPlayerClass = player.playerId === mainPlayerId ? 'is-main-player' : ''; 
                return `<tr class="${isMainPlayerClass}"><td class="player-cell"><img src="static/level${player.level}.svg" class="level-icon-sm" alt="Lvl ${player.level}"><a class="scoreboard-player-link" data-nickname="${player.nickname}">${player.nickname}</a></td><td>${stat(player.kills, isTop.kills)}</td><td>${stat(player.assists, isTop.assists)}</td><td>${player.deaths}</td><td>${stat(player.kdRatio.toFixed(2), isTop.kd)}</td><td>${stat(player.krRatio.toFixed(2), isTop.kr)}</td><td>${stat(player.hsPercentage + '%', isTop.hs)}</td><td>${stat(player.mvps, isTop.mvps)}</td><td>${stat(parseFloat(player.adr || 0).toFixed(1), isTop.adr)}</td></tr>`; 
            }).join(''); 
            scoreboardHTML += `<div class="team-section ${team.result.toLowerCase()}"><div class="team-score-info"><div class="team-name-big">${team.name}</div><div class="team-final-score">${team.score}</div><div class="team-half-scores"><span>${team.firstHalf}</span><span class="half-divider">/</span><span>${team.secondHalf}</span></div></div><div class="team-player-table"><table class="scoreboard-table"><thead><tr><th>Player</th><th>K</th><th>A</th><th>D</th><th>K/D</th><th>K/R</th><th>HS%</th><th>MVPs</th><th>ADR</th></tr></thead><tbody>${tableRows}</tbody></table></div></div>`; 
        }); 
        container.innerHTML = scoreboardHTML; 
        container.querySelectorAll('.scoreboard-table tbody tr').forEach((row) => { 
            row.addEventListener('click', (e) => { 
                e.preventDefault(); 
                e.stopPropagation(); 
                const link = row.querySelector('.scoreboard-player-link'); 
                if (link && link.dataset.nickname) { 
                    const nickname = link.dataset.nickname; 
                    mainInput.value = nickname; 
                    window.scrollTo({ top: 0, behavior: 'smooth' }); 
                    fetchStats(); 
                } 
            }); 
        }); 
    } 

    async function fetchMatchBatch(playerId, offset, limit) { 
        const response = await fetch(`${API_BASE_URL}/player/${playerId}/history/matches?offset=${offset}&limit=${limit}`); 
        if (!response.ok) { 
            if (response.status === 429) { 
                throw new Error("Rate limit exceeded. Please wait."); 
            } 
            const err = await response.json().catch(() => ({ detail: 'Failed to fetch match history from API' })); 
            throw new Error(err.detail); 
        } 
        return await response.json(); 
    } 

    async function initializeMatchHistory(playerId, placeholder, initialMatches) { 
        const historySection = document.createElement('div'); 
        historySection.className = 'match-history-section'; 
        historySection.dataset.offset = 5; 
        historySection.dataset.playerId = playerId; 
        const historyTitle = document.createElement('h2'); 
        historyTitle.className = 'match-history-title'; 
        historyTitle.textContent = 'Match History'; 
        historySection.appendChild(historyTitle); 
        const listContainer = document.createElement('div'); 
        listContainer.className = 'match-list'; 
        historySection.appendChild(listContainer); 
        if (!initialMatches || initialMatches.length === 0) { 
            historySection.innerHTML += `<p style="text-align:center;color:#a0aec0;margin-top:1rem;">No recent CS2 matches found.</p>`; 
            placeholder.replaceWith(historySection); 
            return; 
        } 
        const matchesToRenderInitially = initialMatches.slice(0, 5); 
        renderMatches(matchesToRenderInitially, listContainer); 
        if (initialMatches.length === 10) { 
            const showMoreBtn = document.createElement('button'); 
            showMoreBtn.className = 'show-more-btn'; 
            showMoreBtn.textContent = 'Show More'; 
            historySection.appendChild(showMoreBtn); 
            showMoreBtn.addEventListener('click', async () => { 
                showMoreBtn.disabled = true; 
                showMoreBtn.innerHTML = `<span class="button-spinner" aria-label="Loading more matches"></span> Loading...`; 
                try { 
                    const currentOffset = parseInt(historySection.dataset.offset, 10); 
                    const limit = 5; 
                    const nextBatch = await fetchMatchBatch(playerId, currentOffset, limit); 
                    renderMatches(nextBatch, listContainer); 
                    const newOffset = currentOffset + nextBatch.length; 
                    historySection.dataset.offset = newOffset; 
                    if (nextBatch.length < limit) { 
                        showMoreBtn.remove(); 
                    } else { 
                        showMoreBtn.disabled = false; 
                        showMoreBtn.textContent = 'Show More'; 
                    } 
                } catch (error) { 
                    showMoreBtn.textContent = 'Error'; 
                    showMoreBtn.style.backgroundColor = '#e53e3e'; 
                    console.error(error); 
                    showErrorMessage(error.message); 
                } 
            }); 
        } 
        placeholder.replaceWith(historySection); 
    } 

    function displaySuggestions(suggestions) { 
        let suggestionsHTML = 'Did you mean: '; 
        suggestionsHTML += suggestions.map((player) => `<a href="#" class="suggestion-link" data-nickname="${player.nickname}"><img src="static/level${player.level || 0}.svg" class="suggestion-level-icon" alt="Level ${player.level || 0}"> ${player.nickname}</a>`).join(', '); 
        errorMessageEl.innerHTML = suggestionsHTML; 
        errorMessageEl.style.color = '#a0aec0'; 
    } 

    async function fetchStats() { 
        const mainNickname = mainInput.value.trim(); 
        const headerNickname = headerInput.value.trim(); 
        let nickname = mainNickname || headerNickname; 

        showErrorMessage(''); 
        if (!nickname) return; 

        showView('player-search-view'); 

        const faceitUrlRegex = /^https?:\/\/(www\.)?faceit\.com\/[a-zA-Z-]+\/players\/([a-zA-Z0-9-_]+)/; 
        const urlMatch = nickname.match(faceitUrlRegex); 
        if (urlMatch && urlMatch[2]) nickname = urlMatch[2]; 

        setupResultsView(); 
        showButtonSpinner(); 

        playerOutput.innerHTML = `<div class="spinner-wrapper"><div class="details-spinner"></div></div>`; 
        playerOutput.classList.remove('hidden'); 
        playerSearchView.classList.add('hidden'); 
        featuredPlayersContainer.classList.add('hidden'); 

        try { 
            const statsResponse = await fetch(`${API_BASE_URL}/stats/${encodeURIComponent(nickname)}`); 

            if (!statsResponse.ok) { 
                if (statsResponse.status === 429) { 
                    showErrorMessage("You are making too many requests. Please wait a moment."); 
                    playerOutput.innerHTML = ''; 
                    playerOutput.classList.add('hidden'); 
                    playerSearchView.classList.remove('hidden'); 
                    featuredPlayersContainer.classList.remove('hidden'); 
                    hideButtonSpinner(); 
                    return; 
                } 

                const errorData = await statsResponse.json().catch(() => ({ detail: `Server returned an error: ${statsResponse.status}` })); 

                if (errorData.detail && errorData.detail.toLowerCase().includes('not found')) { 
                    try { 
                        const suggestionsResponse = await fetch(`${API_BASE_URL}/suggest/players/${encodeURIComponent(nickname)}`); 
                        if (suggestionsResponse.ok) { 
                            const suggestions = await suggestionsResponse.json(); 
                            if (suggestions.length > 0) { 
                                displaySuggestions(suggestions); 
                                playerOutput.innerHTML = ''; 
                                playerOutput.classList.add('hidden'); 
                                playerSearchView.classList.remove('hidden'); 
                                featuredPlayersContainer.classList.remove('hidden'); 
                                hideButtonSpinner(); 
                                return; 
                            } 
                        } 
                    } catch (suggestionError) { 
                        console.error("Suggestion fetch failed:", suggestionError); 
                    } 
                } 

                showErrorMessage(errorData.detail); 
                playerOutput.innerHTML = ''; 
                playerOutput.classList.add('hidden'); 
                playerSearchView.classList.remove('hidden'); 
                featuredPlayersContainer.classList.remove('hidden'); 
                hideButtonSpinner(); 
                return; 
            } 

            const statsData = await statsResponse.json(); 

            const [mapStatsResponse, historyResponse] = await Promise.all([ 
                fetch(`${API_BASE_URL}/player/${statsData.player_id}/stats/maps`), 
                fetch(`${API_BASE_URL}/player/${statsData.player_id}/history/matches?offset=0&limit=10`), 
            ]); 

            if (!mapStatsResponse.ok || !historyResponse.ok) { 
                showErrorMessage("Failed to load all player details."); 
                playerOutput.innerHTML = ''; 
                return; 
            } 

            const mapData = await mapStatsResponse.json(); 
            const historyData = await historyResponse.json(); 

            playerOutput.innerHTML = ''; 
            mainInput.value = ''; 
            headerInput.value = ''; 
            headerInput.placeholder = nickname; 
            const mainStatsWrapper = document.createElement('div'); 
            mainStatsWrapper.className = 'main-stats-wrapper'; 
            const levelNum = typeof statsData['Level in cs2'] === 'number' ? statsData['Level in cs2'] : 0; 
            const playerElo = statsData['Faceit Elo cs2']; 
            mainStatsWrapper.appendChild(createAvatarWithLevelIcon(statsData.avatar, levelNum)); 
            const info = document.createElement('div'); 
            info.id = 'player-info'; 
            const nameElo = document.createElement('div'); 
            nameElo.className = 'name-elo-container'; 
            const leftGroup = document.createElement('div'); 
            leftGroup.className = 'name-flag-group'; 
            const flagImg = document.createElement('img'); 
            flagImg.src = `static/flags/${statsData.country ? statsData.country.toLowerCase() : 'un'}.png`; 
            flagImg.alt = `${statsData.country || 'Unknown'} flag`; 
            flagImg.className = 'flag-img'; 
            flagImg.onerror = () => { flagImg.src = 'static/flags/un.png'; }; 
            const nameLink = document.createElement('a'); 
            nameLink.className = 'player-nickname-link'; 
            nameLink.textContent = statsData.nickname; 
            if (statsData.steam_id_64) { 
                nameLink.href = `https://steamcommunity.com/profiles/${statsData.steam_id_64}`; 
                nameLink.target = '_blank'; 
                nameLink.rel = 'noopener noreferrer'; 
                nameLink.title = 'View Steam Profile'; 
            } 
            const faceitLink = document.createElement('a'); 
            faceitLink.href = `https://www.faceit.com/en/players/${statsData.nickname}`; 
            faceitLink.target = '_blank'; 
            faceitLink.rel = 'noopener noreferrer'; 
            faceitLink.className = 'faceit-link'; 
            faceitLink.title = 'View on Faceit'; 
            faceitLink.innerHTML = `<img src="static/faceit.svg" alt="Faceit Profile" style="width: 16px; height: 16px; display: block;">`; 
            leftGroup.appendChild(flagImg); 
            leftGroup.appendChild(nameLink); 
            leftGroup.appendChild(faceitLink); 
            const eloRankGroup = document.createElement('div'); 
            eloRankGroup.className = 'elo-rank-group'; 
            const eloSpan = document.createElement('span'); 
            eloSpan.className = 'player-elo'; 
            eloSpan.textContent = playerElo !== null ? `${formatNumber(playerElo)} ELO` : 'N/A ELO'; 
            eloRankGroup.appendChild(eloSpan); 
            const globalRank = statsData.global_rank; 
            if (globalRank) { 
                const globalRankSpan = document.createElement('span'); 
                globalRankSpan.className = 'player-global-rank'; 
                globalRankSpan.innerHTML = `<img src="static/globe.svg" alt="World Rank"> #${formatNumber(globalRank)}`; 
                globalRankSpan.title = `Global Rank #${formatNumber(globalRank)}`; 
                eloRankGroup.appendChild(globalRankSpan); 
            } 
            nameElo.appendChild(leftGroup); 
            nameElo.appendChild(eloRankGroup); 
            const statsContainer = document.createElement('div'); 
            statsContainer.className = 'stats-container'; 
            const kd = parseFloat((statsData['K/D Ratio'] || '0').toString().trim()); 
            const hs = parseFloat((statsData['Headshots %'] || '0').toString().replace('%', '').trim()); 
            const winrate = parseFloat((statsData['Win Rate %'] || '0').toString().replace('%', ' ').trim()); 
            const categories = [{ title: 'K/D', value: isNaN(kd) ? 'N/A' : kd.toFixed(2) }, { title: 'HS%', value: isNaN(hs) ? 'N/A' : hs.toFixed(0) + '%' }, { title: 'Win Rate', value: isNaN(winrate) ? 'N/A' : winrate.toFixed(0) + '%' }]; 
            categories.forEach((stat, index) => { 
                const item = document.createElement('div'); 
                item.className = 'stat-item'; 
                item.innerHTML = `<div class="stat-title"><img src="${index === 0 ? 'static/crosshair.png' : index === 1 ? 'static/headshot.png' : 'static/trophy2.png'}" alt="${stat.title}" class="stat-icon"> ${stat.title}</div><div class="stat-value">${stat.value}</div>`; 
                statsContainer.appendChild(item); 
            }); 
            info.appendChild(nameElo); 
            info.appendChild(statsContainer); 
            mainStatsWrapper.appendChild(info); 
            playerOutput.appendChild(mainStatsWrapper); 
            playerOutput.appendChild(renderRecentMatchesTimeline(historyData)); 
            playerOutput.appendChild(createLevelProgressBar(playerElo, levelNum)); 
            const newStatsContent = renderNewStats(statsData, mapData, historyData); 
            playerOutput.appendChild(newStatsContent); 
            renderClutchCharts(statsData); 
            const matchHistoryPlaceholder = document.createElement('div'); 
            playerOutput.appendChild(matchHistoryPlaceholder); 
            initializeMatchHistory(statsData.player_id, matchHistoryPlaceholder, historyData); 
        } catch (networkError) { 
            showErrorMessage("Failed to connect to server. Please ensure it's running and check your connection."); 
            playerOutput.innerHTML = ''; 
            playerOutput.classList.add('hidden'); 
            playerSearchView.classList.remove('hidden'); 
            featuredPlayersContainer.classList.remove('hidden'); 
        } finally { 
            hideButtonSpinner(); 
        } 
    } 

    function showButtonSpinner() { 
        fetchBtn.disabled = true; 
        fetchBtn.innerHTML = `<span class="button-spinner"></span>`; 
        headerFetchBtn.disabled = true; 
        headerFetchBtn.innerHTML = `<span class="button-spinner"></span>`; 
    } 

    function hideButtonSpinner() { 
        fetchBtn.disabled = false; 
        fetchBtn.textContent = 'Search'; 
        headerFetchBtn.disabled = false; 
        headerFetchBtn.textContent = 'Search'; 
    } 

    function displayRandomTeam() { 
        const randomTeam = TEAMS[Math.floor(Math.random() * TEAMS.length)]; 
        const textElement = featuredPlayersContainer.querySelector('p'); 
        const listElement = featuredPlayersContainer.querySelector('ul'); 
        if (!textElement || !listElement) return; 
        textElement.textContent = `Or try one of these players from ${randomTeam.name}:`; 
        listElement.innerHTML = ''; 
        randomTeam.players.forEach((player) => { 
            const listItem = document.createElement('li'); 
            const link = document.createElement('a'); 
            link.href = '#'; 
            link.dataset.nickname = player.nickname; 
            link.textContent = player.name; 
            listItem.appendChild(link); 
            listElement.appendChild(listItem); 
        }); 
    } 

    // --- Initial Setup and Event Listeners --- 

    updateResponsiveElements(); 
    window.addEventListener('resize', updateResponsiveElements); 

    setupLeaderboardControls(); 

    tabsContainer.addEventListener('click', (e) => { 
        if (e.target.matches('.tab-button')) showView(e.target.dataset.view); 
    }); 

    fetchBtn.addEventListener('click', fetchStats); 
    headerFetchBtn.addEventListener('click', fetchStats); 

    mainInput.addEventListener('keydown', (event) => { 
        if (event.key === 'Enter') { 
            event.preventDefault(); 
            fetchStats(); 
        } 
    }); 
    headerInput.addEventListener('keydown', (event) => { 
        if (event.key === 'Enter') { 
            event.preventDefault(); 
            fetchStats(); 
        } 
    }); 

    featuredPlayersContainer.addEventListener('click', (event) => { 
        if (event.target.matches('a[data-nickname]')) { 
            event.preventDefault(); 
            mainInput.value = event.target.dataset.nickname; 
            fetchStats(); 
        } 
    }); 

    errorMessageEl.addEventListener('click', (event) => { 
        const target = event.target.closest('.suggestion-link'); 
        if (target) { 
            event.preventDefault(); 
            const nickname = target.dataset.nickname; 
            headerInput.value = nickname; 
            mainInput.value = nickname; 
            fetchStats(); 
        } 
    }); 

    window.addEventListener('scroll', () => { 
        if (resultsAreVisible) { 
            mainHeader.classList.add('scrolled'); 
        } else { 
            mainHeader.classList.toggle('scrolled', window.scrollY > 10); 
        } 
    }); 

    displayRandomTeam(); 
});
