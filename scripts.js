document.addEventListener('DOMContentLoaded', () => {
    const originalTitle = document.title;
    const API_BASE_URL = 'https://ralph.faceitstats.gg';
//    const API_BASE_URL = 'http://ralph.faceitstats.gg/';
//    const API_BASE_URL = 'http://0.0.0.0:8000';
//    const API_BASE_URL = 'https://0.0.0.0:8000/';
//    const API_BASE_URL = 'http://ralph.faceitstats.gg:8000/';
//    const API_BASE_URL = 'https://ralph.faceitstats.gg:8000/';
//    const API_BASE_URL = 'http://ralph.faceitstats.gg/';
//    const API_BASE_URL = 'https://ralph.faceitstats.gg/';
//    const API_BASE_URL = 'http://uvicorn.faceitstats.gg:8000/';
//    const API_BASE_URL = 'https://uvicorn.faceitstats.gg:8000/';
//    const API_BASE_URL = 'http://uvicorn.faceitstats.gg/';
//    const API_BASE_URL = 'https://uvicorn.faceitstats.gg/';
//    const API_BASE_URL = 'http://localhost:8000/';
//    const API_BASE_URL = 'https://localhost:8000/';
    let currentNickname = null;
    let fullGlobalLeaderboard = []; // Store the combined list for "All"
    let currentLang = 'en'; // Default language
    let lastApiStatusData = null; // Store the last successful API status response
    let lastPlayerData = null; // Store the last successfully fetched player data

    // --- NEW: Map for converting language codes to BCP 47 format for dates ---
    const BCP47_LOCALE_MAP = {
        en: 'en-GB', ru: 'ru-RU', pl: 'pl-PL', de: 'de-DE', cs: 'cs-CZ', fr: 'fr-FR', tr: 'tr-TR'
    };

    // --- Translation Functions ---
    const getTranslation = (key, replacements = {}) => {
        // Use dot notation for the English fallback to fix JSHint warning.
        let text = translations[currentLang]?.[key] || translations.en?.[key];
        if (!text) {
            console.warn(`Translation key not found: ${key}`);
            return key; // Return the key itself as a fallback
        }
        for (const placeholder in replacements) {
            text = text.replace(`\${${placeholder}}`, replacements[placeholder]);
        }
        return text;
    };

    const applyTranslations = () => {
        document.querySelectorAll('[data-i18n]').forEach(el => {
            el.textContent = getTranslation(el.dataset.i18n);
        });
        document.querySelectorAll('[data-i18n-html]').forEach(el => {
            el.innerHTML = getTranslation(el.dataset.i18nHtml);
        });
        document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
            el.placeholder = getTranslation(el.dataset.i18nPlaceholder);
        });
        document.querySelectorAll('[data-i18n-content]').forEach(el => {
            el.setAttribute('content', getTranslation(el.dataset.i18nContent));
        });

        updateResponsiveElements();
        // Re-render status tooltip with the new language without a new API call
        if (lastApiStatusData) {
            renderApiStatus(lastApiStatusData);
        }

        // Re-render dynamic content after language change
        if (document.body.classList.contains('player-search-active') && lastPlayerData) {
            renderPlayerStats(lastPlayerData);
        } else if (document.body.classList.contains('leaderboard-active') && currentLeaderboardState.data.length > 0) {
            buildLeaderboardShell(currentLeaderboardState.region);
            renderRankings(currentLeaderboardState.data, true, currentLeaderboardState.isLastPage);
        }
    };

    const setLanguage = (lang) => {
        if (translations[lang]) {
            currentLang = lang;
            localStorage.setItem('lang', lang);
            document.documentElement.lang = lang;
            updateLanguageSelector(lang);
            applyTranslations();
        }
    };

    const getInitialLanguage = () => {
        const urlParams = new URLSearchParams(window.location.search);
        const langFromUrl = urlParams.get('lang');
        const supportedLangs = Object.keys(translations);

        if (langFromUrl && supportedLangs.includes(langFromUrl)) {
            return langFromUrl;
        }

        const langFromStorage = localStorage.getItem('lang');
        if (langFromStorage && supportedLangs.includes(langFromStorage)) {
            return langFromStorage;
        }

        const browserLang = (navigator.languages ? navigator.languages[0] : (navigator.language || navigator.userLanguage)).split('-')[0];
        if (supportedLangs.includes(browserLang)) {
            return browserLang;
        }

        return 'en'; // Default language
    };

    const BENCHMARKS = {
        1: { kd: 0.72, hs: 39 },
        2: { kd: 0.84, hs: 42 },
        3: { kd: 0.91, hs: 44 },
        4: { kd: 0.99, hs: 44 },
        5: { kd: 1.09, hs: 45 },
        6: { kd: 1.13, hs: 46 },
        7: { kd: 1.17, hs: 47 },
        8: { kd: 1.15, hs: 46 },
        9: { kd: 1.14, hs: 47 },
        10: { kd: 1.21, hs: 48 }
    };

    function renderApiStatus(data) {
        if (!data) return;

        const faceitStatusElement = document.getElementById('faceit-status');
        const steamStatusElement = document.getElementById('steam-status');
        if (!faceitStatusElement || !steamStatusElement) return;

        const faceitDot = faceitStatusElement.querySelector('.status-dot');
        const steamDot = steamStatusElement.querySelector('.status-dot');
        const faceitTooltipWrapper = faceitStatusElement.querySelector('.tooltip-content-wrapper');
        const steamTooltip = steamStatusElement.querySelector('.status-tooltip');

        // 1. Helper to standardize status into 3 buckets
        const getSimpleStatus = (rawStatus) => {
            const s = String(rawStatus).toLowerCase();
            if (['operational', 'online'].includes(s)) return { class: 'operational', text: 'Operational' };
            if (['degraded_performance', 'partial_outage', 'degraded', 'rate_limited'].includes(s)) return { class: 'degraded', text: 'Delays' };
            return { class: 'down', text: 'Outage' }; 
        };

        // 2. Render FACEIT (Consolidated)
        if (data.faceit) {
            // The backend already calculates the "worst" status across all components
            // So we can just use data.faceit.status directly.
            const simpleFaceit = getSimpleStatus(data.faceit.status);
            
            faceitDot.className = `status-dot ${simpleFaceit.class}`;
            
            // Single line, no loop
            faceitTooltipWrapper.innerHTML = `
                <p class="tooltip-component">
                    <span class="tooltip-component-name">Faceit API:</span>
                    <span class="tooltip-component-status status-color-${simpleFaceit.class}">${simpleFaceit.text}</span>
                </p>
            `;
        }

        // 3. Render Steam
        if (data.steam) {
            const simpleSteam = getSimpleStatus(data.steam.status);
            steamDot.className = `status-dot ${simpleSteam.class}`;
            
            steamTooltip.innerHTML = `
                <div class="tooltip-content-wrapper">
                    <p class="tooltip-component">
                         <span class="tooltip-component-name">Steam API:</span>
                         <span class="tooltip-component-status status-color-${simpleSteam.class}">${simpleSteam.text}</span>
                    </p>
                </div>
                <p class="tooltip-source">Data from <a href="https://steamcommunity.com/dev" target="_blank" rel="noopener noreferrer">Steam Web API</a></p>
            `;
        }
    }

    async function checkApiStatus() {
        try {
//            const response = await fetch(`${API_BASE_URL}/api/status`);
            const response = await fetch(`https://ralph.faceitstats.gg/api/status`);
            if (!response.ok) {
                if (response.status === 429) {
                    console.warn('API status check rate-limited. Retrying later.');
                    return;
                }
                throw new Error('API status endpoint failed');
            }
            const data = await response.json();
            lastApiStatusData = data;
            renderApiStatus(lastApiStatusData);
        } catch (error) {
            console.error("Could not fetch API status:", error);
            const faceitDot = document.querySelector('#faceit-status .status-dot');
            const steamDot = document.querySelector('#steam-status .status-dot');
            if (faceitDot) faceitDot.className = 'status-dot error';
            if (steamDot) steamDot.className = 'status-dot error';
        }
    }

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
    // START: Replace BOTH of your tsParticles.load() blocks with this:

    // --- Seasonal Particle Loader ---
    const currentMonth = new Date().getMonth(); // 0 = Jan, 11 = Dec
    
    // Check if it's December (month index is 11)
    if (currentMonth === 11) {
        
        document.getElementById('header-tree-icon').style.display = 'inline';
        
        // --- Load SNOW config ---
        tsParticles.load('tsparticles', {
            fullScreen: { enable: true, zIndex: 0 },
            particles: {
                number: { 
                    value: 80, 
                    density: { enable: true, area: 800 } 
                }, 
                color: { value: particleColor },
                shape: { type: 'circle' },
                opacity: {
                    value: { min: 0.1, max: 0.5 },
                    animation: {
                        enable: true,
                        speed: 0.5,
                        minimumValue: 0.1,
                        sync: false
                    }
                },
                size: {
                    value: { min: 1, max: 3 }
                },
                links: { enable: false },
                move: {
                    enable: true,
                    speed: { min: 0.5, max: 1.5 },
                    direction: "bottom",
                    straight: false,
                    random: true,
                    outModes: { default: "out" },
                    wobble: {
                        enable: true,
                        distance: 3,
                        speed: { min: 1, max: 3 }
                    }
                }
            },
            detectRetina: true,
            background: { color: 'transparent' }
        });

    } else {
        // --- Load NORMAL network config ---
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
    }

// END: Replacement block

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
                if (particlesContainer.options.particles.links) {
                    particlesContainer.options.particles.links.color = newParticleColor;
                }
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
        const imageUrls = [ 'static/user.jpg', 'static/maps/unknown.png', 'static/maps/icons/unknown_icon.webp', 'static/flags/un.png', 'static/steam.svg', 'static/faceit.svg', 'static/globe.svg', 'static/crosshair.png', 'static/headshot.png', 'static/trophy2.png', 'static/fire.png', 'static/sun.svg', 'static/dark.png', 'static/refresh.svg' ];
        for (let i = 0; i <= 10; i++) { imageUrls.push(`static/level${i}.svg`); }
        imageUrls.forEach(src => { const img = new Image(); img.src = src; });
    }

    preloadImages();

    const headerTitles = document.querySelectorAll('.header-title');
    const mainInput = document.getElementById('nickname');
    const headerInput = document.getElementById('header-nickname');

    function updateResponsiveElements() {
        const is820 = window.innerWidth <= 630;
        const isResults = document.body.classList.contains('results-shown');
        const newTitleHTML = (is820 && isResults) ? '<span class="purple-text">F</span>S.gg' : '<span class="purple-text">Faceit</span>Stats.gg';

        if (headerTitles) {
            headerTitles.forEach((title) => {
                if (title.closest('#main-header')) {
                    title.innerHTML = newTitleHTML;
                }
            });
        }

        const is600 = window.innerWidth <= 600;
        if (mainInput) {
            mainInput.placeholder = is600 ? getTranslation('nicknamePlaceholderShort') : getTranslation('nicknamePlaceholder');
        }
        if (headerInput) {
            const headerPlaceholder = getTranslation('headerSearchPlaceholder');
            headerInput.placeholder = is600 ? headerPlaceholder.replace(/ .*/, '...') : headerPlaceholder;
        }
    }

    let lastUpdatedTimestamp = null;
    let timestampIntervalId = null;

    function formatTimeAgo(isoString) {
        if (!isoString) return '';

        // Sanitize the ISO string to improve browser compatibility by removing microseconds.
        const sanitizedIsoString = isoString.replace(/(\.\d+)/, '');

        const now = new Date();
        const past = new Date(sanitizedIsoString);

        // Check if the date was parsed correctly. If not, return a generic fallback.
        if (isNaN(past.getTime())) {
            console.error("Invalid date string provided to formatTimeAgo:", isoString);
            return getTranslation('timeJustNow'); // Fallback for invalid dates
        }

        const seconds = Math.floor((now - past) / 1000);

        const intervals = [
            { ge: 31536000, divisor: 31536000, singular: 'timeYear', plural: 'timeYears' },
            { ge: 2592000, divisor: 2592000, singular: 'timeMonth', plural: 'timeMonths' },
            { ge: 604800, divisor: 604800, singular: 'timeWeek', plural: 'timeWeeks' },
            { ge: 86400, divisor: 86400, singular: 'timeDay', plural: 'timeDays' },
            { ge: 3600, divisor: 3600, singular: 'timeHour', plural: 'timeHours' },
            { ge: 60, divisor: 60, singular: 'timeMinute', plural: 'timeMinutes' }
        ];

        if (seconds < 60) {
            return getTranslation('timeJustNow');
        }

        for (const interval of intervals) {
            if (seconds >= interval.ge) {
                const count = Math.floor(seconds / interval.divisor);
                const key = count === 1 ? interval.singular : interval.plural;
                return getTranslation(key, { count });
            }
        }
        return getTranslation('timeJustNow');
    }

    function updateTimestampDisplay() {
        const mobileEl = document.getElementById('timestamp-mobile');

        if (lastUpdatedTimestamp && mobileEl) {
            const timeAgo = formatTimeAgo(lastUpdatedTimestamp);
            mobileEl.textContent = getTranslation('lastRefresh', { timeAgo });
            mobileEl.classList.remove('hidden');
        } else if (mobileEl) {
            mobileEl.classList.add('hidden');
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

    const LEVEL_GRADIENTS = { 0: 'linear-gradient(90deg, #718096, #5a6473)', 1: 'linear-gradient(90deg, #d3d3d3, #b0b0b0)', 2: 'linear-gradient(90deg, #71c474, #1cdc05)', 3: 'linear-gradient(90deg, #71c474, #1cdc05)', 4: 'linear-gradient(90deg, #fcec5c, #faca04)', 5: 'linear-gradient(90deg, #fcec5c, #faca04)', 6: 'linear-gradient(90deg, #fcec5c, #faca04)', 7: 'linear-gradient(90deg, #fcec5c, #faca04)', 8: 'linear-gradient(90deg, #f58544, #fa630c)', 9: 'linear-gradient(90deg, #f58a4c, #fa630c)', 10: 'linear-gradient(90deg, #de4646, #fc1c04)', };
    const TEAMS = [
    {
        name: 'Team Vitality',
        players: [
            { name: 'ZywOo', nickname: 'ZywOo' },
            { name: 'apEX', nickname: 'apEX' },
            { name: 'flameZ', nickname: 'flameZ-' },
            { name: 'mezii', nickname: 'mezii--' },
            { name: 'ropz', nickname: 'ropz' }
        ]
    },
    {
        name: 'FaZe Clan',
        players: [
            { name: 'karrigan', nickname: 'karrigan' },
            { name: 'frozen', nickname: 'frozen_-' },
            { name: 'broky', nickname: 'broky' },
            { name: 'Twistzz', nickname: 'Twistzz' },
            { name: 'jcobbb', nickname: '1jcobbb' }
        ]
    },
    {
        name: 'Team Spirit',
        players: [
            { name: 'chopper', nickname: 'Chopperis' },
            { name: 'donk', nickname: 'donk666' },
            { name: 'sh1ro', nickname: 'sh1ro' },
            { name: 'zweih', nickname: 'zweih666' },
            { name: 'tN1R', nickname: 'tN1R' }
        ]
    },
    {
        name: 'G2 Esports',
        players: [
            { name: 'huNter-', nickname: 'hNt-' },
            { name: 'malbsMd', nickname: 'malbsMd' },
            { name: 'HeavyGod', nickname: 'HeavyGod' },
            { name: 'SunPayus', nickname: 'SunPayus' },
            { name: 'matys', nickname: 'matys_-' }
        ]
    },
    {
        name: 'Natus Vincere',
        players: [
            { name: 'Aleksib', nickname: 'Aleksib' },
            { name: 'b1t', nickname: 'b1t' },
            { name: 'iM', nickname: '-iM' },
            { name: 'w0nderful', nickname: 'w0nderful' },
            { name: 'makazze', nickname: 'makazze' }
        ]
    },
    {
        name: 'MOUZ',
        players: [
            { name: 'torzsi', nickname: 'torzsi' },
            { name: 'xertioN', nickname: 'xertioN' },
            { name: 'Jimpphat', nickname: 'Jimpphat' },
            { name: 'Brollan', nickname: 'Brollan' },
            { name: 'Spinx', nickname: 'Spinx' }
        ]
    }
];
    const INITIAL_DISPLAY_LIMIT = 100;

    let resultsAreVisible = false;
    let currentLeaderboardState = { region: 'EU', limit: INITIAL_DISPLAY_LIMIT, offset: 0, data: [], isLoading: false, isLastPage: false };
    const badgeWreathPath = "M7.042 6.773a10 10 0 00-1.297-.375l-.008-.008c-.15-.442-.255-.885-.352-1.365a9.5 9.5 0 012.1-1.515 10 10 0 00-.023 1.41c.405.21.803.458 1.155.713-.57.307-1.102.69-1.575 1.14m11.213-.375c.15-.443.255-.885-.353-1.365a9.5 9.5 0 00-2.1-1.515c.037.487.052.945.022 1.41-.405.21-.795.457-1.155.712a7 7 0 011.575 1.14c.413-.15.855-.285 1.297-.375zM20.85 8.28c-.27.39-.555.758-.87 1.103-.442-.09-.9-.15-1.343-.173a7.2 7.2 0 00-.99-1.672 9 9 0 011.343-.195c.21-.413.383-.84.54-1.298.54.683.982 1.433 1.32 2.235m-.487 4.53a11 11 0 001.237-.667 9.6 9.6 0 00-.308-2.573q-.482.529-1.02.968a9 9 0 00-1.304-.368c.165.63.24 1.283.232 1.935q.587.304 1.163.698zm.36 3.18a10 10 0 01-1.388.113 9 9 0 00-.788-1.11 7 7 0 00.555-1.86c.368.255.728.54 1.05.855a8 8 0 001.32-.48 9.3 9.3 0 01-.75 2.482zm-2.333 3.173c-.458-.12-.9-.278-1.328-.465v.007a8 8 0 00-.27-1.327c.503-.42.908-.938 1.268-1.478.247.39.427.78.615 1.208.45.052.937.104 1.402.09-.48.72-1.027 1.402-1.687 1.965M7.207 17.37a8 8 0 00-.27 1.328v-.008q-.641.284-1.327.465c-.66-.563-1.208-1.245-1.688-1.965.465.015.953-.03 1.403-.09.187-.428.367-.818.615-1.208.36.54.772 1.058 1.267 1.478m-2.535-1.267c.233-.39.51-.773.788-1.11a6.5 6.5 0 01-.555-1.86 8 8 0 00-1.05.855 9 9 0 01-1.32-.48c.12.862.39 1.695.75 2.482.477.067.925.112 1.387.113m.128-3.99c-.382.195-.772.435-1.162.697v.008A13 13 0 012.4 12.15a9.6 9.6 0 01.308-2.572q.482.529 1.02.967c.427-.157.87-.277 1.305-.367a7 7 0 00-.233 1.935m-.78-2.73c.442-.098.9-.15 1.342-.173a7.2 7.2 0 01.99-1.672 10 10 0 00-1.342-.195 10 10 0 01-.54-1.298A9.6 9.6 0 003.15 8.28c.27.398.555.765.87 1.103m9.02 11.536l1.345.52-.27.699L12 21.321l-2.115.817-.27-.7 1.345-.52L7.807 19.7l.27-.7L12 20.517 15.923 19l.27.7zm2.004-12.781c.033-.05.114-.033.114.033v6.76c0 .033-.098.082-.146.066-.663-.26-1.49-.588-2.391-.945a586 586 0 00-6.041-2.37c-.066-.032-.033-.131.048-.131h6.251c.379-.623.8-1.28 1.402-2.22z";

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
        lastPlayerData = null; // Clear player data when switching views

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

            // Always re-fetch when the view is shown to ensure data is fresh.
            handleRegionClick(currentLeaderboardState.region);
        }
        updateResponsiveElements();
    }

    function buildLeaderboardShell(region) {
        const regionKeyMap = { All: 'regionAll', EU: 'regionEU', NA: 'regionNA', SA: 'regionSA', OCE: 'regionOCE', SEA: 'regionSEA' };
        const displayRegionName = getTranslation(regionKeyMap[region] || region.toUpperCase());
        const leaderboardTitleText = getTranslation('leaderboardTitle', { regionName: sanitizeHTML(displayRegionName) });

        leaderboardView.innerHTML = `
            <div class="leaderboard-header">
                <h2 class="leaderboard-title">${leaderboardTitleText}</h2>
            </div>
            <div class="region-selector-container" id="region-selector">
                ${Object.keys(regionKeyMap).map((r) =>`<button class="region-selector-btn ${r === region ? 'active' : ''}" data-region="${r}">${r}</button>`).join('')}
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
            showMoreBtn.innerHTML = `<span class="button-spinner"></span> ${getTranslation('loading')}`;
        }

        try {
            // --- NEW: Special handling for "All" region ---
            if (currentLeaderboardState.region === 'All') {

                // --- NEW PAGINATED LOGIC ---
                if (isNewFetch) {
                    // Reset on new "All" fetch
                    fullGlobalLeaderboard = [];
                    currentLeaderboardState.data = [];
                    currentLeaderboardState.offset = 0;
                }

                // We need to fetch enough players to cover the *current* offset + one more page
                // e.g., offset 0, limit 100 -> fetch 100.
                // e.g., offset 100, limit 100 -> fetch 200.
                const totalToFetch = currentLeaderboardState.offset + currentLeaderboardState.limit;
                
                // Cap fetching at 1000 (API limit)
                const fetchLimit = Math.min(totalToFetch, 1000); 
                
                const regionsToFetch = ['EU', 'NA', 'SA', 'OCE', 'SEA'];
                let allPlayersMap = new Map();
                let lastUpdated = null;

                const fetchPromises = regionsToFetch.map(async (region) => {
                    // Fetch the top `fetchLimit` from each region
                    const response = await fetch(`${API_BASE_URL}/rankings/games/cs2/regions/${region}?limit=${fetchLimit}&offset=0`);
                    if (!response.ok) {
                        console.warn(`Failed to fetch ${region} for 'All' leaderboard`);
                        return null;
                    }
                    return await response.json();
                });

                const results = await Promise.all(fetchPromises);

                for (const data of results) {
                    if (data && data.players) {
                        if (data.last_updated && (!lastUpdated || new Date(data.last_updated) > new Date(lastUpdated))) {
                            lastUpdated = data.last_updated;
                        }
                        data.players.forEach(player => {
                            // Use a Map to de-duplicate players
                            if (!allPlayersMap.has(player.player_id)) {
                                allPlayersMap.set(player.player_id, player);
                            }
                        });
                    }
                }

                if (allPlayersMap.size === 0 && isNewFetch) {
                    // Only throw an error if it's a new fetch and *nothing* loaded
                    throw new Error('Failed to load any regional data for "All" leaderboard.');
                }

                // Sort by ELO and re-assign position
                const combinedPlayers = Array.from(allPlayersMap.values());
                combinedPlayers.sort((a, b) => (b.faceit_elo || 0) - (a.faceit_elo || 0));
                combinedPlayers.forEach((player, index) => {
                    player.position = index + 1;
                });

                fullGlobalLeaderboard = combinedPlayers; // Store the full *sorted* list of *all players fetched so far*

                // Get just the players for the *current* page
                const newPlayers = fullGlobalLeaderboard.slice(currentLeaderboardState.offset, totalToFetch);

                if (isNewFetch) {
                    currentLeaderboardState.data = newPlayers;
                } else {
                    currentLeaderboardState.data.push(...newPlayers);
                }

                currentLeaderboardState.offset = currentLeaderboardState.data.length; // Set offset to current total
                
                const totalFetched = allPlayersMap.size;
                // isLastPage is true if we got fewer players than we asked for OR if we've hit the 1000 regional cap
                // OR if the number of new players found is less than the limit (means we've exhausted the sorted list)
                currentLeaderboardState.isLastPage = newPlayers.length < currentLeaderboardState.limit || fetchLimit >= 1000 || currentLeaderboardState.offset >= totalFetched;


                if (lastUpdated) {
                    lastUpdatedTimestamp = lastUpdated;
                    startTimestampUpdates();
                }

                // Render the *entire* list we've built up so far
                renderRankings(currentLeaderboardState.data, true, currentLeaderboardState.isLastPage);
                // --- END OF NEW PAGINATED LOGIC ---

            } else {
                // --- This is the ORIGINAL logic for EU, NA, SA, etc. ---
                if (isNewFetch) {
                    fullGlobalLeaderboard = []; // Clear the global list when switching to a normal region
                    // --- MODIFIED --- Reset data and offset for regional ---
                    currentLeaderboardState.data = [];
                    currentLeaderboardState.offset = 0;
                    // --- END MODIFIED ---
                }
                
                // --- MODIFIED --- Use the correct offset for regional
                const { region, limit } = currentLeaderboardState;
                const offset = currentLeaderboardState.offset; // Use the stored offset
                // --- END MODIFIED ---
                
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

                currentLeaderboardState.offset = currentLeaderboardState.data.length; // Set offset to current total

                // Check if this is the last page
                const isLastPage = newPlayers.length < limit || currentLeaderboardState.offset >= 1000; // Cap at 1000 for regional
                currentLeaderboardState.isLastPage = isLastPage;

                renderRankings(currentLeaderboardState.data, true, isLastPage);
            }

            leaderboardOutput.dataset.initialized = 'true';

        } catch (error) {
            console.error("Error fetching rankings:", error);
            if (tableContainer) {
                tableContainer.innerHTML = `<p style="text-align:center; padding: 2rem;">${getTranslation('leaderboardLoadingError')}</p>`;
            }
            showErrorMessage(getTranslation('errorFailedToConnect'));
            leaderboardOutput.dataset.initialized = '';
            fullGlobalLeaderboard = [];
        } finally {
            currentLeaderboardState.isLoading = false;
            const finalShowMoreBtn = leaderboardOutput.querySelector('.show-more-btn');
            if (finalShowMoreBtn) {
                finalShowMoreBtn.disabled = false;
                finalShowMoreBtn.innerHTML = getTranslation('showMore');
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
            const eloText = getTranslation('podiumElo', {elo: formatNumber(player.faceit_elo)});
            const level = safeStat(player.game_skill_level, 0);
            const country = sanitizeHTML(player.country) || 'un';

            let rankClass = 'rank-standard';
            if (rank === 1) rankClass = 'rank-1';
            else if (rank === 2) rankClass = 'rank-2';
            else if (rank === 3) rankClass = 'rank-3';

            let rankText = `#${rank}`;
            const currentRegion = currentLeaderboardState.region;
            if (currentRegion.toLowerCase() !== 'all') {
                rankText = `#${rank} (${currentRegion.toUpperCase()})`;
            }

            const rankBadgeHTML = `<div class="rank-badge-container ${rankClass}">
                <span class="rank-badge-text">${rankText}</span>
                <svg class="rank-badge-icon" viewBox="0 0 24 24">
                    <path class="badge-icon-background" d="M12 24c6.627 0 12-5.373 12-12S18.627 0 12 0 0 5.373 0 12s5.373 12 12 12"></path>
                    <path class="badge-icon-wreath" d="${badgeWreathPath}"></path>
                </svg>
            </div>`;

            return `
                <div class="podium-item podium-item-${rank}" data-nickname="${nickname}">
                    ${rankBadgeHTML}
                    <img src="${avatar}" alt="${nickname}" class="podium-avatar" onerror="this.src='static/user.jpg';">
                    <div class="podium-name-group">
                        <img src="static/flags/${country.toLowerCase()}.png" class="podium-flag" alt="${country}" onerror="this.src='static/flags/un.png';">
                        <div class="podium-nickname">${nickname}</div>
                    </div>
                    <div class="podium-elo-level-group">
                        <img src="static/level${level}.svg" class="podium-level-icon" alt="Level ${level}" onerror="this.onerror=null; this.src='static/level0.svg';">
                        <div class="podium-elo">${eloText}</div>
                    </div>
                </div>
            `;
        }).join('');

        podiumContainer.innerHTML = `<div class="leaderboard-podium">${podiumHTML}</div>`;
        podiumContainer.querySelectorAll('.podium-item').forEach(item => {
            item.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const nickname = e.currentTarget.dataset.nickname;
                showView('player-search-view');
                fetchStats(nickname);
                window.scrollTo({ top: 0, behavior: 'smooth' });
            });
        });
    }

    function renderRankings(playersToRender, isNew, isLastPage) {
        const tableContainer = leaderboardOutput.querySelector('#leaderboard-table-container');
        const podiumContainer = leaderboardOutput.querySelector('#leaderboard-podium-container');

        const isDesktop = window.innerWidth > 900;

        // --- UPDATED RESPONSIVE HEADER LOGIC ---
        const screenWidth = window.innerWidth;
        let rankHeaderText;
        let weekChangeHeaderText;

        if (screenWidth < 900) { // --- MODIFIED --- Was 550px
            // On tablets and phones
            rankHeaderText = '#'; // --- MODIFIED --- Changed from 'getTranslation('leaderboardHeaderRank')'
            weekChangeHeaderText = getTranslation('leaderboardHeaderWeekChange'); // 'Δ Week'
        } else { 
            // On large screens
            rankHeaderText = getTranslation('leaderboardHeaderRank'); // 'RANK'
            weekChangeHeaderText = 'WEEKLY CHANGE'; // Hardcoded as requested
        }
        // --- END UPDATED LOGIC ---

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
            // --- MODIFIED --- Use new header text variables
            tableContainer.innerHTML = `<div class="leaderboard-container"><div class="leaderboard-table-wrapper"><table class="leaderboard-table"><thead><tr>
                <th>${rankHeaderText}</th>
                <th>${weekChangeHeaderText}</th>
                <th>${getTranslation('leaderboardHeaderPlayer')}</th>
                <th>${getTranslation('leaderboardHeaderLevel')}</th>
                <th>${getTranslation('leaderboardHeaderElo')}</th>
            </tr></thead><tbody></tbody></table></div></div>`;
            // --- END MODIFIED ---
        }

        let tbody = tableContainer.querySelector('tbody');
        if (!tbody) return;

        if (isNew) {
            tbody.innerHTML = ''; // Clear only if it's a new render, not an append
        }

        if (tablePlayers.length === 0 && podiumPlayers.length === 0) {
            tableContainer.innerHTML = `<p style="text-align:center; padding: 2rem;">${getTranslation('leaderboardNoPlayers')}</p>`;
            return;
        }

        const rowsHTML = tablePlayers.map(player => {
            const level = safeStat(player.game_skill_level, 0);
            const steamLink = player.steam_id_64 ? `<a href="https://steamcommunity.com/profiles/${player.steam_id_64}" target="_blank" rel="noopener noreferrer" class="leaderboard-icon-link steam-icon-link" title="View on Steam" onclick="event.stopPropagation()"><img src="../static/steam.svg" alt="Steam Profile"></a>` : '';
            const faceitLink = `<a href="https://www.faceit.com/en/players/${encodeURIComponent(safeStat(player.nickname))}" target="_blank" rel="noopener noreferrer" class="leaderboard-icon-link faceit-icon-link" title="View on FACEIT" onclick="event.stopPropagation()"><img src="../static/faceit.svg" alt="Faceit Profile"></a>`;
            let weeklyChangeHTML = '<td>-</td>';
            if (player.weekly_change > 0) weeklyChangeHTML = `<td class="week-change-up">▲ ${player.weekly_change}</td>`;
            else if (player.weekly_change < 0) weeklyChangeHTML = `<td class="week-change-down">▼ ${Math.abs(player.weekly_change)}</td>`;

            let badgeHTML = '';
            const rank = player.position;
            if (rank && rank <= 1000) {
                const regionText = (player.region_code || currentLeaderboardState.region) === 'All' ? '' : ` (${(player.region_code || currentLeaderboardState.region).toUpperCase()})`;
                let rankClass = 'rank-standard';
                if (rank === 1) rankClass = 'rank-1';
                else if (rank === 2) rankClass = 'rank-2';
                else if (rank === 3) rankClass = 'rank-3';

                badgeHTML = `<div class="rank-badge-container ${rankClass}">
                    <span class="rank-badge-text">#${rank}${regionText}</span>
                    <svg class="rank-badge-icon" viewBox="0 0 24 24">
                        <path class="badge-icon-background" d="M12 24c6.627 0 12-5.373 12-12S18.627 0 12 0 0 5.373 0 12s5.373 12 12 12"></path>
                        <path class="badge-icon-wreath" d="${badgeWreathPath}"></path>
                    </svg>
                </div>`;
            }

            const nickname = sanitizeHTML(player.nickname);
            const country = sanitizeHTML(player.country) || 'un';
            return `
                <tr data-nickname="${nickname}">
                    <td>${player.position}</td>
                    ${weeklyChangeHTML}
                    <td>
                        <div class="leaderboard-player-cell">
                            <img src="${sanitizeHTML(player.avatar) || 'static/user.jpg'}" alt="${nickname}" class="leaderboard-avatar" onerror="this.src='static/user.jpg';">
                            <div class="leaderboard-nickname-group">
                                <img src="static/flags/${country.toLowerCase()}.png" class="flag-img" alt="${country}" onerror="this.src='static/flags/un.png';">
                                <a href="#" class="leaderboard-nickname" data-nickname="${nickname}">${nickname}</a>
                                ${badgeHTML}
                            </div>
                            <div class="leaderboard-icon-links">${faceitLink}${steamLink}</div>
                        </div>
                    </td>
                    <td><img src="static/level${level}.svg" class="leaderboard-level-icon" alt="Level ${level}" onerror="this.onerror=null; this.src='static/level0.svg';"></td>
                    <td class="leaderboard-elo">${formatNumber(player.faceit_elo)}</td>
                </tr>`;
        }).join('');

        tbody.innerHTML = rowsHTML; // Set the full HTML at once

        addShowMoreButton(isLastPage, tableContainer);

        tbody.querySelectorAll('tr').forEach((row) => {
            row.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const nickname = row.dataset.nickname;
                if(nickname) {
                    showView('player-search-view');
                    fetchStats(nickname);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                }
            });
        });
    }

    function addShowMoreButton(isLastPage, container) {
        let showMoreBtn = container.querySelector('.show-more-btn');
        if (showMoreBtn) showMoreBtn.remove();

        // If this is not the last page, show the button.
        // This works for 'All' (max ~5000) and specific regions (max 1000)
        if (!isLastPage) {
            showMoreBtn = document.createElement('button');
            showMoreBtn.className = 'show-more-btn';
            showMoreBtn.textContent = getTranslation('showMore');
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

        // --- NEW ---
        const accountCheckIcon = document.createElement('div');
        accountCheckIcon.className = 'account-check-icon';
        wrapper.appendChild(accountCheckIcon);
        // --- END NEW ---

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
        let eloToNextText = getTranslation('maxLevel');
        if (safePlayerLevel === 0 || playerElo === null || isNaN(playerElo)) eloToNextText = getTranslation('unranked');
        else if (safePlayerLevel < 10) {
            const nextLevel = safePlayerLevel + 1;
            const eloNeeded = eloRanges.find((r) => r.level === nextLevel).min;
            const eloDiff = eloNeeded - playerElo;
            eloToNextText = eloDiff > 0 ? getTranslation('eloToNext', {eloDiff, nextLevel}) : getTranslation('youAreLevel', {playerLevel});
        }
        section.innerHTML = `<div class="progress-info"><span>${getTranslation('levelLabel', {level: 1})}</span><span class="elo-to-next">${eloToNextText}</span><span>${getTranslation('levelLabel', {level: 10})}</span></div><div class="progress-bar-track"><div class="progress-bar-fill"></div><div class="player-elo-marker" title="${playerElo !== null && !isNaN(playerElo) ? playerElo + ' ELO' : 'No ELO'}"></div></div><div class="level-markers"></div>`;
        section.querySelector('.progress-bar-fill').style.background = 'var(--text-color-muted)';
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

    const ELO_THRESHOLDS = { 2: 501, 3: 751, 4: 901, 5: 1051, 6: 1201, 7: 1351, 8: 1531, 9: 1751, 10: 2001 };

    function getLevelFromElo(elo) {
        if (elo >= 2001) return 10;
        if (elo >= 1751) return 9;
        if (elo >= 1531) return 8;
        if (elo >= 1351) return 7;
        if (elo >= 1201) return 6;
        if (elo >= 1051) return 5;
        if (elo >= 901) return 4;
        if (elo >= 751) return 3;
        if (elo >= 501) return 2;
        return 1;
    }

    const getOrCreateTooltip = (chart) => {
        let tooltipEl = chart.canvas.parentNode.querySelector('#chartjs-tooltip');
        if (!tooltipEl) {
            tooltipEl = document.createElement('div');
            tooltipEl.id = 'chartjs-tooltip';
            tooltipEl.innerHTML = '<table></table>';
            chart.canvas.parentNode.appendChild(tooltipEl);
        }
        return tooltipEl;
    };

    const externalTooltipHandler = (context) => {
        const { chart, tooltip } = context;
        const tooltipEl = getOrCreateTooltip(chart);
        const { isDragging } = chart.options.plugins.dragSelect;

        if (tooltip.opacity === 0 || isDragging) {
            tooltipEl.style.opacity = 0;
            return;
        }

        const validHistory = chart.options.plugins.tooltip.validHistory;
        if (!validHistory || validHistory.length === 0) return;

        if (tooltip.body) {
            const tableBody = document.createElement('tbody');
            tooltip.dataPoints.forEach(dataPoint => {
                const matchData = validHistory[dataPoint.dataIndex];
                if (!matchData) return;

                const currentElo = matchData.elo;
                const eloChange = matchData.eloChange;
                const level = getLevelFromElo(currentElo);

                let eloChangeHTML = '';
                if (eloChange !== null && eloChange !== undefined) {
                    const sign = eloChange >= 0 ? '+' : '';
                    const color = eloChange >= 0 ? 'var(--win-color)' : 'var(--loss-color)';
                    eloChangeHTML = ` <span style="font-weight: 700; color: ${color};">(${sign}${eloChange})</span>`;
                }

                const tr = document.createElement('tr');
                const td = document.createElement('td');
                td.className = 'tooltip-body';

                const eloText = `ELO: ${currentElo}${eloChangeHTML}`;
                const levelText = `${getTranslation('levelLabel', { level: level })}`;

                td.innerHTML = `${eloText}<br>${levelText}`;
                tr.appendChild(td);
                tableBody.appendChild(tr);
            });

            const table = tooltipEl.querySelector('table');
            while (table.firstChild) {
                table.firstChild.remove();
            }
            table.appendChild(tableBody);
        }

        const { offsetLeft: positionX, offsetTop: positionY } = chart.canvas;
        tooltipEl.style.opacity = 1;
        tooltipEl.style.left = positionX + tooltip.caretX + 'px';
        tooltipEl.style.top = positionY + tooltip.caretY + 'px';
        tooltipEl.style.transform = 'translate(-50%, -120%)';
    };

    const verticalLinePlugin = {
        id: 'customVerticalLine',
        afterDraw: (chart) => {
            if (chart.tooltip && chart.tooltip._active && chart.tooltip._active.length) {
                const ctx = chart.ctx;
                const activePoint = chart.tooltip._active[0];
                const x = activePoint.element.x;
                const topY = chart.scales.y.top;
                const bottomY = chart.scales.y.bottom;
                const style = getComputedStyle(document.documentElement);
                const lineColor = style.getPropertyValue('--border-color-strong').trim();

                ctx.save();
                ctx.beginPath();
                ctx.moveTo(x, topY);
                ctx.lineTo(x, bottomY);
                ctx.lineWidth = 2;
                ctx.strokeStyle = lineColor;
                ctx.setLineDash([6, 6]);
                ctx.stroke();
                ctx.restore();
            }
        }
    };

    // START: Make sure your plugin looks like this
    const horizontalLevelLinesPlugin = {
        id: 'horizontalLevelLines',
        afterDraw: (chart) => {
            const { ctx, chartArea: { left, right }, scales: { y } } = chart;
            const eloData = chart.data.datasets[0].data;

            if (!eloData || eloData.length === 0) return;

            const lastElo = eloData[eloData.length - 1];
            const currentLevel = getLevelFromElo(lastElo);

            const style = getComputedStyle(document.documentElement);
            // 1. This line defines the grey color
            const neutralColor = style.getPropertyValue('--text-color-muted').trim();
            ctx.save();

            const potentialLevels = [currentLevel + 1];

            potentialLevels.forEach(level => {
                const eloThreshold = ELO_THRESHOLDS[level];

                if (eloThreshold && eloThreshold >= y.min && eloThreshold <= y.max) {
                    const yPos = y.getPixelForValue(eloThreshold);

                    ctx.beginPath();
                    ctx.moveTo(left, yPos);
                    ctx.lineTo(right, yPos);
                    ctx.lineWidth = 1;
                    // 2. This line makes the DASHED LINE grey
                    ctx.strokeStyle = neutralColor;
                    ctx.setLineDash([4, 4]);
                    ctx.stroke();

                    // 3. This line makes the TEXT next to it grey
                    ctx.fillStyle = neutralColor;
                    ctx.font = '600 10px Poppins';
                    ctx.textAlign = 'right';
                    ctx.fillText(getTranslation('levelLabel', { level: level }), right - 5, yPos - 5);
                }
            });

            ctx.restore();
        }
    };
// END: Make sure your plugin looks like this

    const dragSelectPlugin = {
        id: 'dragSelect',
        afterEvent: (chart, args) => {
            const { event } = args;
            const selectionState = chart.options.plugins.dragSelect;
            const selectionTooltip = document.getElementById('chart-selection-tooltip');
            if (!selectionTooltip) return;

            if (event.type === 'mousedown') {
                const points = chart.getElementsAtEventForMode(event.native, 'index', { intersect: false });
                if (points.length) {
                    selectionState.isDragging = true;
                    selectionState.startIndex = points[0].index;
                    args.changed = true;
                }
            }
            else if (event.type === 'mousemove') {
                if (selectionState.isDragging) {
                    const points = chart.getElementsAtEventForMode(event.native, 'index', { intersect: false });
                    if (points.length) {
                        selectionState.endIndex = points[0].index;
                    }

                    const { startIndex, endIndex } = selectionState;

                    if (startIndex !== null && endIndex !== null && startIndex !== endIndex) {
                        const eloData = chart.data.datasets[0].data;
                        const startElo = eloData[startIndex];
                        const endElo = eloData[endIndex];
                        const diff = endElo - startElo;
                        const sign = diff >= 0 ? '+' : '';
                        const color = diff >= 0 ? 'var(--win-color)' : 'var(--loss-color)';

                        selectionTooltip.innerHTML = `Elo Change: <span style="color: ${color};">${sign}${diff}</span>`;
                        selectionTooltip.style.opacity = 1;
                        selectionTooltip.style.left = `${event.native.pageX}px`;
                        selectionTooltip.style.top = `${event.native.pageY}px`;
                    } else {
                        selectionTooltip.style.opacity = 0;
                    }
                    args.changed = true;
                }
            }
            else if (event.type === 'mouseup' || event.type === 'mouseout') {
                if (selectionState.isDragging) {
                    selectionState.isDragging = false;
                    selectionState.startIndex = null;
                    selectionState.endIndex = null;
                    selectionTooltip.style.opacity = 0;
                    args.changed = true;
                }
            }
        },
        afterDraw: (chart) => {
            const { ctx } = chart;
            const { isDragging, startIndex, endIndex } = chart.options.plugins.dragSelect;

            if (isDragging && startIndex !== null && endIndex !== null && startIndex !== endIndex) {
                const startMeta = chart.getDatasetMeta(0).data[startIndex];
                const endMeta = chart.getDatasetMeta(0).data[endIndex];
                const chartArea = chart.chartArea;

                const xStart = startMeta.x;
                const xEnd = endMeta.x;

                ctx.save();
                ctx.fillStyle = 'rgba(139, 92, 246, 0.2)';
                ctx.fillRect(Math.min(xStart, xEnd), chartArea.top, Math.abs(xEnd - xStart), chartArea.height);
                ctx.restore();
            }
        }
    };

    function renderEloChart(fullHistory, numGames) {
        // Safety check: ensure history exists
        if (!fullHistory || fullHistory.length < 2) return;

        // Slice the history to the requested number of games
        const historySlice = fullHistory.slice(0, numGames);
        
        const canvas = document.getElementById('elo-chart-canvas');
        if (!canvas) return;

        const existingChart = Chart.getChart(canvas);
        if (existingChart) {
            existingChart.destroy();
        }

        // Reverse history so it goes Left (Old) -> Right (New)
        const reversedHistory = [...historySlice].reverse();
        const validHistory = reversedHistory.filter(match => match.elo != null);

        if (validHistory.length < 2) return;

        const labels = validHistory.map(match => match.date);
        const eloData = validHistory.map(match => match.elo);

        const style = getComputedStyle(document.documentElement);
        const textColorMuted = style.getPropertyValue('--text-color-muted').trim();
        const borderColor = style.getPropertyValue('--border-color').trim();

        // Update the Title and Difference
        const titleEl = document.getElementById('elo-chart-title');
        if (titleEl) {
            const eloDifference = validHistory[validHistory.length - 1].elo - validHistory[0].elo;
            const sign = eloDifference >= 0 ? '+' : '';
            const colorClass = eloDifference > 0 ? 'win-color' : (eloDifference < 0 ? 'loss-color' : '');
            titleEl.innerHTML = `${getTranslation('eloHistoryTitle', {numGames})} <span class="elo-difference-display ${colorClass}">(${sign}${eloDifference})</span>`;
        }

        const ctx = canvas.getContext('2d');
        const gradient = ctx.createLinearGradient(0, 0, 0, 250);
        gradient.addColorStop(0, `${textColorMuted}40`);
        gradient.addColorStop(1, `${textColorMuted}00`);

        new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [{
                    label: 'ELO',
                    data: eloData,
                    borderColor: textColorMuted,
                    backgroundColor: gradient,
                    fill: true,
                    borderWidth: 2,
                    pointRadius: 2,
                    pointHoverRadius: 5,
                    pointBackgroundColor: textColorMuted,
                    tension: 0.1
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: {
                    mode: 'index',
                    intersect: false,
                },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        enabled: false,
                        external: externalTooltipHandler,
                        validHistory: validHistory
                    },
                    dragSelect: { isDragging: false, startIndex: null, endIndex: null },
                    horizontalLevelLines: {}
                },
                scales: {
                    y: {
                        title: { 
                            display: true, 
                            text: 'Elo', 
                            color: textColorMuted, 
                            font: { size: 12, weight: '600', family: 'Poppins' } 
                        },
                        grid: { color: borderColor, drawBorder: false },
                        ticks: { color: textColorMuted, font: { weight: '600' } },
                        afterDataLimits: (scale) => {
                            scale.max = scale.max * 1.05;
                            scale.min = scale.min * 0.95;
                        }
                    },
                    x: {
                        title: { 
                            display: true, 
                            text: 'Date', 
                            color: textColorMuted, 
                            font: { size: 12, weight: '600', family: 'Poppins' },
                            padding: { top: 10 } 
                        },
                        grid: { display: false },
                        ticks: {
                            display: true,
                            color: textColorMuted,
                            font: { weight: '600' },
                            autoSkip: true,
                            maxRotation: 0,
                            minRotation: 0,
                            maxTicksLimit: 6,
                            callback: function(value, index, ticks) {
                                const labelVal = this.getLabelForValue(value);
                                let date = new Date(labelVal);
                                
                                // Safety: Handle timestamps that might be in seconds (Unix) vs ms
                                // If year is 1970, it's likely seconds, so multiply by 1000
                                if (date.getFullYear() === 1970) {
                                    date = new Date(labelVal * 1000);
                                }
                                
                                if (isNaN(date.getTime())) return "";

                                const day = date.getDate();
                                const month = date.toLocaleString('en-GB', { month: 'short' });
                                const year = date.getFullYear().toString().slice(-2);
                                
                                return `${day}-${month}-${year}`;
                            }
                        }
                    }
                }
            },
            plugins: [verticalLinePlugin, horizontalLevelLinesPlugin, dragSelectPlugin]
        });
    }

    function renderNewStats(statsData, mapData, historyData, mapEloChanges, loadoutData) { // Added loadoutData param
        const container = document.createElement('div');
        container.className = 'stats-grid-container';
        const matches = safeStat(statsData.Matches, 0);
        const wins = safeStat(statsData.Wins, 0);
        const resultKeyMap = {'Win': 'W', 'Loss': 'L', 'Draw': 'D', 'Unknown': '?'};
        const recentResultsHTML = historyData.slice(0, 5).reverse().map((m) => `<span class="${m.result.toLowerCase()}-color">${sanitizeHTML(resultKeyMap[m.result] || '?')}</span>`).join(' ');
        
        // Fallback for loadout if undefined (backend update pending)
        const knifeName = loadoutData ? sanitizeHTML(loadoutData.knife) : "Default Knife";
        const glovesName = loadoutData ? sanitizeHTML(loadoutData.gloves) : "Default Gloves";

        let mapStatsHTML = `<p style="color: var(--text-color-subtle); font-size: 0.9rem; text-align: center; padding-top: 1rem;">${getTranslation('noMapData')}</p>`;
        if (mapData && mapData.length > 0) {
            const maxMatches = mapData[0].matches;
            mapStatsHTML = mapData.map((map) => {
                const eloData = mapEloChanges ? mapEloChanges[map.name] : null;
                let eloDisplayHTML = '';
                if (eloData && (eloData.gains > 0 || eloData.losses > 0)) {
                    const netElo = eloData.gains - eloData.losses;
                    const colorClass = netElo > 0 ? 'win-color' : (netElo < 0 ? 'loss-color' : '');
                    const sign = netElo > 0 ? '+' : '';
                    if (netElo !== 0) {
                        eloDisplayHTML = ` <span class="${colorClass}">(${sign}${netElo})</span>`;
                    }
                }

                const totalMatches = parseInt(map.matches, 10);
                const winRate = parseInt(map.win_rate, 10);
                const mapWins = Math.round(totalMatches * (winRate / 100));
                const mapLosses = totalMatches - mapWins;
                const winLossDisplay = `(<span class="win-color">W:${mapWins}</span> <span class="loss-color">L:${mapLosses}</span>)`;

                return `<div class="map-list-item">
                            <div class="map-list-info">
                                <img src="static/maps/icons/${sanitizeHTML(map.name.toLowerCase())}_icon.webp" alt="${sanitizeHTML(map.name)}" class="map-list-icon" onerror="this.src='static/maps/icons/unknown_icon.webp';">
                                <span class="map-list-name">${sanitizeHTML(map.name)}</span>
                            </div>
                            <div class="map-list-bar-container">
                                <div class="map-list-bar-fill" style="width: ${maxMatches > 0 ? (map.matches / maxMatches) * 100 : 0}%;"></div>
                            </div>
                            <span class="map-list-matches">${totalMatches} ${winLossDisplay}${eloDisplayHTML}</span>
                        </div>`;
            }).join('');
        }
        
        // --- NEW HTML STRUCTURE ---
        container.innerHTML = `<div class="stats-row">
            <div class="stats-card stats-card-centered performance-card">
            <h3 class="stats-card-title">${getTranslation('performanceTitle')}</h3>
            <div class="stats-card-centered-content">
                <div class="stat-group">
                    <p class="stat-main recent-wl-string">${recentResultsHTML || 'N/A'}</p>
                </div>
                <div class="stat-group">
                    <p class="stat-main">${formatNumber(matches)}</p>
                    <p class="stat-sub">${getTranslation('matchHistory')}</p>
                </div>
                <div class="stat-group">
                    <p class="stat-main" style="font-size: 1.2rem;">W: ${wins}&nbsp;&nbsp;&nbsp;L: ${matches > 0 ? matches - wins : 0}</p>
                    <p class="stat-sub">${getTranslation('longestWinStreak', {streak: safeStat(statsData['Longest Win Streak'], 0)})}</p>
                </div>
            </div> </div>
            
            <div class="stats-card overall-stats-card">
                <h3 class="stats-card-title">Loadout</h3>
                <div class="summary-stats-container">
                    <div class="stat-group-with-icon">
                        <div class="stat-text-block">
                            <p class="stat-main" style="font-size: 1.1rem; white-space: normal; line-height: 1.3;">${knifeName}</p>
                            <p class="stat-sub">Knife</p>
                        </div>
                    </div>
                    <div class="stat-group-with-icon">
                        <div class="stat-text-block">
                            <p class="stat-main" style="font-size: 1.1rem; white-space: normal; line-height: 1.3;">${glovesName}</p>
                            <p class="stat-sub">Gloves</p>
                        </div>
                    </div>
                </div>
            </div>
            
            <div class="stats-card map-stats-card">
                <h3 class="stats-card-title">${getTranslation('mostPlayedMaps')}</h3>
                <div class="map-stats-list">${mapStatsHTML}</div>
            </div>
        </div>`;
        return container;
    }

    function renderPlayerStats(data) {
        // Added 'loadout' to the destructured object
        const { profile, stats, map_stats, match_history, map_elo_changes, account_check, loadout } = data;

        const isRefresh = !!playerOutput.querySelector('.player-header-container');
        let headerContainer;

        if (isRefresh) {
            headerContainer = playerOutput.querySelector('.player-header-container');
            updatePlayerHeaderDOM(headerContainer, profile, stats, account_check);
            playerOutput.querySelectorAll(':scope > *:not(.player-header-container)').forEach(el => el.remove());
        } else {
            // ... (Same header creation logic as before)
            
            // Copy-paste existing header logic here if you need the full function, 
            // but for brevity I'm focusing on the changes. 
            // Assuming standard header creation...
            playerOutput.innerHTML = ''; 
            // ... (Header creation code) ...
            // ...
            
            // Re-inserting the header creation logic for context:
            const saneNickname = sanitizeHTML(profile.nickname);
            headerInput.placeholder = saneNickname;

            headerContainer = document.createElement('div');
            headerContainer.className = 'player-header-container';

            const mainStatsWrapper = document.createElement('div');
            mainStatsWrapper.className = 'main-stats-wrapper';
            mainStatsWrapper.appendChild(createAvatarWithLevelIcon(profile.avatar, profile.cs2_level));

            const info = document.createElement('div');
            info.id = 'player-info';
            
            // ... (Header population logic: Name, Flag, ELO, Stats Items) ...
            // I will skip repeating the 150 lines of DOM creation here as they are unchanged.
            // Just ensure you paste the ORIGINAL logic back if replacing the whole file.
            
            // START SIMPLIFIED HEADER LOGIC FOR CONTEXT
             const rank = profile.global_rank;
            const region = profile.region;
            let rankBadgeHTML = '';
            let globalRankDisplayHTML = '';

            if (rank && rank <= 1000) {
                const regionText = region && region !== 'All' ? ` (${region.toUpperCase()})` : '';
                let rankClass = 'rank-standard';
                if (rank == 1) rankClass = 'rank-1'; else if (rank == 2) rankClass = 'rank-2'; else if (rank == 3) rankClass = 'rank-3';

                rankBadgeHTML = `<div class="rank-badge-container ${rankClass}">
                    <span class="rank-badge-text">#${rank}${regionText}</span>
                    <svg class="rank-badge-icon" viewBox="0 0 24 24">
                        <path class="badge-icon-background" d="M12 24c6.627 0 12-5.373 12-12S18.627 0 12 0 0 5.373 0 12s5.373 12 12 12"></path>
                        <path class="badge-icon-wreath" d="${badgeWreathPath}"></path>
                    </svg>
                </div>`;
            } else if (rank) {
                globalRankDisplayHTML = `<span class="player-global-rank" title="Global Rank #${formatNumber(rank)}"><img src="static/globe.svg" alt="World Rank"> #${formatNumber(rank)}</span>`;
            }

            const statusMap = { ingame: 'steamStatusIngame', online: 'steamStatusOnline', offline: 'steamStatusOffline' };
            const statusClass = profile.steam_status?.status || 'offline';
            const statusKey = statusMap[statusClass] || 'steamStatusOffline';
            const statusText = getTranslation(statusKey);
            const statusIndicatorHTML = `
                <span class="steam-status-indicator">
                    <span class="status-dot ${statusClass}"></span>
                    <span class="status-tooltip">${statusText}</span>
                </span>`;

            const playerLevel = profile.cs2_level || 1;
            const levelBenchmarks = BENCHMARKS[playerLevel] || BENCHMARKS[1];

            info.innerHTML = `
            <div class="name-elo-container">
                <div class="name-flag-group">
                    <img src="static/flags/${profile.country ? sanitizeHTML(profile.country.toLowerCase()) : 'un'}.png" alt="${sanitizeHTML(profile.country)||'N/A'}" class="flag-img" onerror="this.src='static/flags/un.png';">
                    <a class="player-nickname-link" href="https://steamcommunity.com/profiles/${profile.steam_id_64}" target="_blank" rel="noopener noreferrer" title="View Steam Profile">${saneNickname}</a>
                    ${statusIndicatorHTML}
                    ${rankBadgeHTML}
                    <a href="https://www.faceit.com/en/players/${encodeURIComponent(profile.nickname)}" target="_blank" rel="noopener noreferrer" class="faceit-link" title="View on Faceit"><img src="static/faceit.svg" alt="Faceit Profile" style="width:16px;height:16px;"></a>
                </div>
                <div class="elo-rank-group">
                    <span class="player-elo">${profile.cs2_elo ? formatNumber(profile.cs2_elo) + ' ELO' : 'N/A ELO'}</span>
                    ${globalRankDisplayHTML}
                </div>
            </div>
            <div class="stats-container">
                <div class="stat-item">
                    <div class="stat-title"><img src="static/crosshair.png" class="stat-icon"> ${getTranslation('statKD')}</div>
                    <div class="stat-value-group">
                        <div class="stat-value">${parseFloat(stats['K/D Ratio']).toFixed(2)}</div>
                        ${createComparisonIndicatorHTML(parseFloat(stats['K/D Ratio']), levelBenchmarks.kd, 'K/D', playerLevel)}
                    </div>
                </div>
                <div class="stat-item">
                    <div class="stat-title"><img src="static/headshot.png" class="stat-icon"> ${getTranslation('statHS')}</div>
                    <div class="stat-value-group">
                        <div class="stat-value">${parseFloat(stats['Headshots %']).toFixed(0)}%</div>
                        ${createComparisonIndicatorHTML(parseFloat(stats['Headshots %']), levelBenchmarks.hs, 'HS%', playerLevel, true)}
                    </div>
                </div>
                <div class="stat-item">
                    <div class="stat-title"><img src="static/trophy2.png" class="stat-icon"> ${getTranslation('statWinRate')}</div>
                    <div class="stat-value-group">
                        <div class="stat-value">${parseFloat(stats['Win Rate %']).toFixed(0)}%</div>
                    </div>
                </div>
            </div>`;
            mainStatsWrapper.appendChild(info);
            headerContainer.appendChild(mainStatsWrapper);

            renderOrUpdateAccountCheck(account_check, mainStatsWrapper.querySelector('.avatar-wrapper'));

            const refreshBtn = document.createElement('button');
            refreshBtn.id = 'refresh-stats-btn';
            refreshBtn.title = 'Refresh Stats';
            refreshBtn.innerHTML = `<img src="static/refresh.svg" alt="Refresh Stats" onerror="this.style.display='none'">`;
            refreshBtn.addEventListener('click', () => {renderOrUpdateAccountCheck(account_check, mainStatsWrapper.querySelector('.avatar-wrapper'));
                if (currentNickname && !refreshBtn.disabled) {
                    fetchStats(currentNickname);
                }
            });
            headerContainer.appendChild(refreshBtn);
            playerOutput.appendChild(headerContainer);
            // END SIMPLIFIED HEADER LOGIC
        }

        playerOutput.appendChild(createLevelProgressBar(profile.cs2_elo, profile.cs2_level));

        const eloChartSection = document.createElement('div');
        eloChartSection.className = 'elo-chart-section';
        eloChartSection.innerHTML = `
            <h2 class="elo-chart-title" id="elo-chart-title"></h2>
            <div class="elo-chart-controls">
                <button class="chart-period-btn" data-games="10">10</button>
                <button class="chart-period-btn" data-games="25">25</button>
                <button class="chart-period-btn" data-games="50">50</button>
            </div>
            <div class="elo-chart-container">
                <canvas id="elo-chart-canvas"></canvas>
                <div id="chart-selection-tooltip"></div>
            </div>
        `;
        playerOutput.appendChild(eloChartSection);

        const isMobile = window.innerWidth <= 600;
        const defaultGames = isMobile ? 25 : 50; // Default to 50 (Max)
        renderEloChart(match_history, defaultGames);

        eloChartSection.querySelectorAll('.chart-period-btn').forEach(btn => {
            btn.classList.toggle('active', parseInt(btn.dataset.games, 10) === defaultGames);
        });

        eloChartSection.querySelector('.elo-chart-controls').addEventListener('click', (e) => {
            if (e.target.matches('.chart-period-btn')) {
                const numGames = parseInt(e.target.dataset.games, 10);

                eloChartSection.querySelectorAll('.chart-period-btn').forEach(btn => btn.classList.remove('active'));
                e.target.classList.add('active');

                renderEloChart(match_history, numGames);
            }
        });

        // --- Pass 'loadout' to renderNewStats ---
        const newStatsContent = renderNewStats(stats, map_stats, match_history, map_elo_changes, loadout);
        playerOutput.appendChild(newStatsContent);
        const matchHistoryPlaceholder = document.createElement('div');
        matchHistoryPlaceholder.id = 'match-history-placeholder';
        playerOutput.appendChild(matchHistoryPlaceholder);
        initializeMatchHistory(profile.player_id, match_history);
    }

    function formatRelativeDate(timestamp) {
        const now = new Date();
        const matchDate = new Date(timestamp);
        const diffDays = Math.floor((now - matchDate) / (1000 * 60 * 60 * 24));
        if (diffDays === 0) return getTranslation('today');
        if (diffDays === 1) return getTranslation('yesterday');
        return getTranslation('daysAgo', {diffDays});
    }

    function renderMatches(matchesWithDetails, listContainer) {
        const newRows = []; // <-- This is correct
        matchesWithDetails.forEach((match) => {
            const details = match.details;
            if (!details || !details.mapName) {
                console.error("Skipping match with incomplete details:", match);
                return;
            }
            const matchRow = document.createElement('div');
            const resultText = getTranslation(`matchResult${match.result}`);
            matchRow.className = `match-row ${match.result.toLowerCase()}`;
            matchRow.dataset.matchId = match.matchId;
            const mapDisplayName = sanitizeHTML(details.mapName.replace('de_', ''));
            const mapImageName = mapDisplayName.toLowerCase();

            let eloChangeHTML = '';
            if (match.eloChange !== null && match.eloChange !== undefined) {
                const sign = match.eloChange > 0 ? '+' : '';
                const colorClass = match.eloChange > 0 ? 'win-color' : 'loss-color';
                eloChangeHTML = `<div class="perf-item elo-change-item"><span class="perf-title">ELO</span><span class="perf-value ${colorClass}">${sign}${match.eloChange}</span></div>`;
            }

            matchRow.innerHTML = `<div class="match-content"><div class="match-header"><div class="match-result-group"><span class="match-result">${resultText}</span></div><div class="match-meta"><a href="https://www.faceit.com/en/cs2/room/${match.matchId}" class="matchroom-link" target="_blank" rel="noopener noreferrer" title="View on FACEIT" onclick="event.stopPropagation()"><img src="static/faceit.svg" class="matchroom-icon" alt="Faceit Icon"> ${getTranslation('matchroom')}</a><span class="match-date">${formatRelativeDate(match.date)}</span></div></div><div class="match-body"><div class="map-info"><img src="static/maps/${mapImageName}.png" alt="${mapDisplayName}" class="map-image" onerror="this.onerror=null;this.src='static/maps/unknown.png';"><span class="map-name-detail">${mapDisplayName}</span></div><div class="player-perf"><div class="perf-item"><span class="perf-title">${getTranslation('kad')}</span><span class="perf-value">${details.kills}-${details.assists}-${details.deaths}</span></div>${eloChangeHTML}</div></div></div><div class="scoreboard-container"></div>`;
            listContainer.appendChild(matchRow);
            matchRow.addEventListener('click', handleMatchClick);
            
            newRows.push(matchRow); // <-- This is correct
        });
        
        return newRows; // <-- THIS WAS THE MISSING LINE
    }
    
    async function preloadMatchDetails(matchRows) {
        if (!matchRows || matchRows.length === 0) return;

        // Wait a brief moment to let the main page render finish first (UI responsiveness)
        await new Promise(resolve => setTimeout(resolve, 500));

        console.log(`%cStarting sequential preload for ${matchRows.length} matches...`, 'color: #88aaff;');

        // Loop through them ONE BY ONE (Sequential)
        for (const row of matchRows) {
            
            // 1. Safety Check: If user navigated away or cleared list, stop.
            if (!document.body.contains(row)) return;

            // 2. Skip if already loaded or loading
            if (row.scoreboardData || row.isPreloading) continue;

            const matchId = row.dataset.matchId;
            if (!matchId) continue;

            try {
                row.isPreloading = true;

                // 3. Fetch the data
                const response = await fetch(`${API_BASE_URL}/matches/${matchId}/scoreboard`);
                
                if (!response.ok) {
                    // If backend is busy (429/502), silently fail and let user click to retry later
                    delete row.isPreloading;
                    continue; 
                }

                const data = await response.json();

                // 4. Store data if the row still exists
                if (document.body.contains(row)) {
                    row.scoreboardData = data;
                    
                    // Optional: Add a visual indicator that data is ready (e.g. subtle border change)
                    // row.style.borderLeftColor = 'var(--primary-gradient-end)'; 
                }
                
                delete row.isPreloading;

            } catch (error) {
                delete row.isPreloading;
                // console.warn(`Background load skipped for ${matchId}`);
            }

            // 5. THE SECRET SAUCE: Small delay between requests to let the Pi breathe.
            // 200ms delay = 5 matches per second. Fast enough for user, slow enough for Pi.
            await new Promise(r => setTimeout(r, 200));
        }
        
        console.log('%cSequential preload complete.', 'color: #48bb78;');
    }

    async function handleMatchClick(event) {
        const matchRow = event.currentTarget;
        const scoreboardContainer = matchRow.querySelector('.scoreboard-container');
        const historySection = matchRow.closest('.match-history-section');
        const mainPlayerId = historySection ? historySection.dataset.playerId : null;
        
        matchRow.classList.toggle('expanded');

        if (scoreboardContainer.innerHTML !== '' || !matchRow.classList.contains('expanded')) return;
        
        // If the data was successfully pre-loaded, this will be true and it will render instantly.
        if (matchRow.scoreboardData) {
            renderScoreboard(matchRow.scoreboardData, scoreboardContainer, mainPlayerId);
            return;
        }

        // If the data is not there, it will now run this fetch block.
        scoreboardContainer.innerHTML = `<div class="spinner-wrapper"><div class="details-spinner"></div></div>`;
        try {
            const response = await fetch(`${API_BASE_URL}/matches/${matchRow.dataset.matchId}/scoreboard`);
            if (!response.ok) throw new Error(getTranslation('scoreboardFailed'));
            const data = await response.json();
            matchRow.scoreboardData = data; // Set the data
            
            // --- THIS IS THE CORRECTED LINE ---
            delete matchRow.isPreloading; // Stop the pre-load from trying to set it again
            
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
                adr: Math.max(...team.players.map(p => p.adr ? parseFloat(p.adr) : 0))
            };
            const tableRows = team.players.map((player) => {
                const isTop = {
                    kills: player.kills === maxStats.kills && maxStats.kills > 0,
                    adr: player.adr && parseFloat(player.adr) === maxStats.adr && maxStats.adr > 0
                };
                const stat = (value, isTopStat) => isTopStat ? `<span class="top-stat">${sanitizeHTML(value)}</span>` : sanitizeHTML(value);

                let badgeHTML = '';
                const rank = player.global_rank;
                const region = player.region;

                if (rank && rank <= 100) {
                    const regionText = region && region !== 'All' ? ` (${region.toUpperCase()})` : '';
                    let rankClass = 'rank-standard';
                    if (rank == 1) rankClass = 'rank-1';
                    else if (rank == 2) rankClass = 'rank-2';
                    else if (rank == 3) rankClass = 'rank-3';

                    badgeHTML = `<div class="rank-badge-container scoreboard-badge ${rankClass}">
                        <span class="rank-badge-text">#${rank}${regionText}</span>
                        <svg class="rank-badge-icon" viewBox="0 0 24 24">
                            <path class="badge-icon-background" d="M12 24c6.627 0 12-5.373 12-12S18.627 0 12 0 0 5.373 0 12s5.373 12 12 12"></path>
                            <path class="badge-icon-wreath" d="${badgeWreathPath}"></path>
                        </svg>
                    </div>`;
                }

                const nickname = sanitizeHTML(player.nickname);
                const avatar = sanitizeHTML(player.avatar) || 'static/user.jpg';
                const plusMinus = player.kills - player.deaths;
                const plusMinusClass = plusMinus > 0 ? 'plus-minus-positive' : (plusMinus < 0 ? 'plus-minus-negative' : '');
                const plusMinusSign = plusMinus > 0 ? '+' : '';
                const country = sanitizeHTML(player.country) || 'un';

                return `<tr class="${player.playerId === mainPlayerId ? 'is-main-player' : ''}">
                    <td>
                        <div class="scoreboard-player-cell">
                             <img src="static/level${safeStat(player.level, 0)}.svg" alt="Lvl ${safeStat(player.level, 0)}" class="scoreboard-level-icon" onerror="this.src='static/level0.svg';">
                             <img src="static/flags/${country.toLowerCase()}.png" class="scoreboard-flag" alt="${country}" onerror="this.src='static/flags/un.png';">
                             <img src="${avatar}" alt="${nickname}'s avatar" class="scoreboard-avatar" onerror="this.src='static/user.jpg';">
                            <a class="scoreboard-player-link" data-nickname="${nickname}">${nickname}</a>
                            ${badgeHTML}
                        </div>
                    </td>
                    <td>${stat(player.kills, isTop.kills)}-${sanitizeHTML(player.deaths)}</td>
                    <td class="${plusMinusClass}">${plusMinusSign}${plusMinus}</td>
                    <td>${stat(player.adr ? parseFloat(player.adr).toFixed(1) : 'N/A', isTop.adr)}</td>
                </tr>`;
            }).join('');
            const teamName = sanitizeHTML(team.name.replace(/^team_/, ''));
            scoreboardHTML += `<div class="team-section ${team.result.toLowerCase()}">
                                <div class="team-score-info">
                                    <div class="team-score-label">${getTranslation('team')}</div>
                                    <div class="team-name-big">${teamName}</div>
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
                                            <tr><th>${getTranslation('player')}</th><th>${getTranslation('kad')}</th><th>${getTranslation('plusMinus')}</th><th>${getTranslation('adr')}</th></tr>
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
                const nickname = link.dataset.nickname;
                fetchStats(nickname);
                window.scrollTo({ top: 0, behavior: 'smooth' });
            }
        }));
    }

    async function initializeMatchHistory(playerId, initialMatches) {
        const placeholder = document.getElementById('match-history-placeholder');
        if (!placeholder) return;

        if (!initialMatches || initialMatches.length === 0) {
            placeholder.innerHTML = `<div class="match-history-section"><h2 class="match-history-title">${getTranslation('matchHistory')}</h2><p style="text-align:center;color:var(--text-color-muted);margin-top:1rem;">${getTranslation('noMatches')}</p></div>`;
            return;
        }

        const historySection = document.createElement('div');
        historySection.className = 'match-history-section';
        historySection.dataset.playerId = playerId;
        historySection.innerHTML = `<h2 class="match-history-title">${getTranslation('matchHistory')}</h2><div class="match-list"></div>`;

        const listContainer = historySection.querySelector('.match-list');
        const initialSlice = initialMatches.slice(0, 5);
        
        // --- 1. CAPTURE THE NEW ROWS ---
        const initialRows = renderMatches(initialSlice, listContainer); 

        // --- 2. CALL THE PRE-LOADER (don't "await" it) ---
        preloadMatchDetails(initialRows);

        let matchesShown = initialSlice.length;
        const matchesPerClick = 10;
        const maxMatches = 45;

        if (initialMatches.length > matchesShown) {
            const showMoreBtn = document.createElement('button');
            showMoreBtn.className = 'show-more-btn';
            showMoreBtn.textContent = getTranslation('showMore');
            historySection.appendChild(showMoreBtn);

            showMoreBtn.addEventListener('click', async () => {
                showMoreBtn.disabled = true;
                showMoreBtn.innerHTML = `<span class="button-spinner"></span> ${getTranslation('loading')}`;

                await new Promise(resolve => setTimeout(resolve, 250));

                const nextBatch = initialMatches.slice(matchesShown, matchesShown + matchesPerClick);
                if (nextBatch.length > 0) {
                    
                    // --- 3. CAPTURE AND PRE-LOAD *ONLY* THE NEW ROWS ---
                    const newRows = renderMatches(nextBatch, listContainer);
                    matchesShown += nextBatch.length;
                    preloadMatchDetails(newRows); // Call pre-loader for the new ones
                }

                if (matchesShown >= maxMatches || matchesShown >= initialMatches.length) {
                    showMoreBtn.remove();
                } else {
                    showMoreBtn.disabled = false;
                    showMoreBtn.textContent = getTranslation('showMore');
                }
            });
        }

        placeholder.replaceWith(historySection);
    }

    function displaySuggestions(suggestions) {
        let suggestionsHTML = suggestions.map(p => `<a href="#" class="suggestion-link" data-nickname="${sanitizeHTML(p.nickname)}"><img src="static/level${p.level||0}.svg" class="suggestion-level-icon" alt="Lvl ${p.level||0}"> ${sanitizeHTML(p.nickname)}</a>`).join(', ');
        errorMessageEl.innerHTML = getTranslation('didYouMean') + suggestionsHTML;
        errorMessageEl.style.color = 'var(--text-color-muted)';
    }

    const createComparisonIndicatorHTML = (playerStat, benchStat, statLabel, playerLevel, isPercentage = false) => {
        if (isNaN(playerStat) || isNaN(benchStat)) return '';

        const diff = playerStat - benchStat;
        const colorClass = diff >= 0 ? 'week-change-up' : 'week-change-down';
        const arrow = diff >= 0 ? '▲' : '▼';

        const formattedBenchStat = isPercentage ? benchStat.toFixed(0) : benchStat.toFixed(2);
        const benchSuffix = isPercentage ? '%' : '';
        const tooltipText = `Level ${playerLevel} Avg: ${formattedBenchStat}${benchSuffix}`;

        return `
            <div class="stat-comparison-indicator ${colorClass}">
                <span>${arrow}</span>
                <div class="stat-comparison-tooltip">${tooltipText}</div>
            </div>
        `;
    };


    function renderOrUpdateAccountCheck(accountCheckData, container) {
    // container is the .avatar-wrapper
    const accountIcon = container.querySelector('.account-check-icon');
    const oldTooltip = container.querySelector('.account-check-tooltip');

    if (oldTooltip) {
        oldTooltip.remove();
    }

    if (!accountCheckData || !accountIcon) {
        if (accountIcon) accountIcon.style.display = 'none';
        return;
    }

    const { score, level, reasons } = accountCheckData;

    // 1. Update the icon's class and make it visible
    accountIcon.className = `account-check-icon level-${level.toLowerCase()}`; // e.g., "level-normal"
    accountIcon.style.display = 'block';

    // 2. Create the new tooltip
    const tooltip = document.createElement('div');
    tooltip.className = 'account-check-tooltip';

    const reasonsHTML = reasons.slice(0, 5).map(reason => `
        <li class="tooltip-reason ${reason.type}">
            ${sanitizeHTML(reason.text)}
        </li>
    `).join('');

    tooltip.innerHTML = `
        <div class="tooltip-header">
            Account Score: ${score}/100
        </div>
        <ul class="tooltip-reasons-list">
            ${reasonsHTML}
        </ul>
    `;

    // 3. Append tooltip to the avatar wrapper (the container)
    container.appendChild(tooltip);

    // 4. Add hover listeners to the icon
    accountIcon.addEventListener('mouseenter', () => {
        tooltip.classList.add('tooltip-visible');
    });
    accountIcon.addEventListener('mouseleave', () => {
        tooltip.classList.remove('tooltip-visible');
    });
}

    function updatePlayerHeaderDOM(headerContainer, profile, stats, accountCheckData) {
        headerContainer.querySelector('#player-avatar').src = profile.avatar || 'static/user.jpg';
        headerContainer.querySelector('.level-icon').src = `static/level${profile.cs2_level || 0}.svg`;

        const nameFlagGroup = headerContainer.querySelector('.name-flag-group');
        nameFlagGroup.querySelector('.flag-img').src = `static/flags/${profile.country ? sanitizeHTML(profile.country.toLowerCase()) : 'un'}.png`;
        nameFlagGroup.querySelector('.flag-img').alt = sanitizeHTML(profile.country) || 'N/A';
        const nicknameLink = nameFlagGroup.querySelector('.player-nickname-link');
        nicknameLink.href = `https://steamcommunity.com/profiles/${profile.steam_id_64}`;
        nicknameLink.textContent = sanitizeHTML(profile.nickname);
        nameFlagGroup.querySelector('.faceit-link').href = `https://www.faceit.com/en/players/${encodeURIComponent(profile.nickname)}`;

        const statusMap = { ingame: 'steamStatusIngame', online: 'steamStatusOnline', offline: 'steamStatusOffline' };

        let statusIndicator = nameFlagGroup.querySelector('.steam-status-indicator');
        if (!statusIndicator) {
            statusIndicator = document.createElement('span');
            statusIndicator.className = 'steam-status-indicator';
            nicknameLink.insertAdjacentElement('afterend', statusIndicator);
        }
        const statusClass = profile.steam_status?.status || 'offline';
        const statusKey = statusMap[statusClass] || 'steamStatusOffline';
        const statusText = getTranslation(statusKey);
        statusIndicator.innerHTML = `
            <span class="status-dot ${statusClass}"></span>
            <span class="status-tooltip">${statusText}</span>
        `;

        const eloRankGroup = headerContainer.querySelector('.elo-rank-group');
        const rank = profile.global_rank;
        const region = profile.region;
        let rankBadgeHTML = '';
        let globalRankDisplayHTML = '';

        if (rank && rank <= 1000) {
            const regionText = region && region !== 'All' ? ` (${region.toUpperCase()})` : '';
            let rankClass = 'rank-standard';
            if (rank == 1) rankClass = 'rank-1'; else if (rank == 2) rankClass = 'rank-2'; else if (rank == 3) rankClass = 'rank-3';

            rankBadgeHTML = `<div class="rank-badge-container ${rankClass}">
                <span class="rank-badge-text">#${rank}${regionText}</span>
                <svg class="rank-badge-icon" viewBox="0 0 24 24">
                    <path class="badge-icon-background" d="M12 24c6.627 0 12-5.373 12-12S18.627 0 12 0 0 5.373 0 12s5.373 12 12 12"></path>
                    <path class="badge-icon-wreath" d="${badgeWreathPath}"></path>
                </svg>
            </div>`;
        } else if (rank) {
            globalRankDisplayHTML = `<span class="player-global-rank" title="Global Rank #${formatNumber(rank)}"><img src="static/globe.svg" alt="World Rank"> #${formatNumber(rank)}</span>`;
        }

        eloRankGroup.innerHTML = `<span class="player-elo">${profile.cs2_elo ? formatNumber(profile.cs2_elo) + ' ELO' : 'N/A ELO'}</span>${globalRankDisplayHTML}`;

        nameFlagGroup.querySelector('.rank-badge-container')?.remove();
        if (rankBadgeHTML) {
            statusIndicator.insertAdjacentHTML('afterend', rankBadgeHTML);
        }

        const playerLevel = profile.cs2_level || 1;
        const levelBenchmarks = BENCHMARKS[playerLevel] || BENCHMARKS[1];
        const statItems = headerContainer.querySelectorAll('.stat-item');

        if (statItems[0]) { // K/D
            statItems[0].querySelector('.stat-title').innerHTML = `<img src="static/crosshair.png" class="stat-icon"> ${getTranslation('statKD')}`;
            const valueGroup = statItems[0].querySelector('.stat-value-group');
            valueGroup.innerHTML = `
                <div class="stat-value">${parseFloat(stats['K/D Ratio']).toFixed(2)}</div>
                ${createComparisonIndicatorHTML(parseFloat(stats['K/D Ratio']), levelBenchmarks.kd, 'K/D', playerLevel)}
            `;
        }
        if (statItems[1]) { // HS%
            statItems[1].querySelector('.stat-title').innerHTML = `<img src="static/headshot.png" class="stat-icon"> ${getTranslation('statHS')}`;
            const valueGroup = statItems[1].querySelector('.stat-value-group');
            valueGroup.innerHTML = `
                <div class="stat-value">${parseFloat(stats['Headshots %']).toFixed(0)}%</div>
                ${createComparisonIndicatorHTML(parseFloat(stats['Headshots %']), levelBenchmarks.hs, 'HS%', playerLevel, true)}
            `;
        }
        if (statItems[2]) { // Win Rate
            statItems[2].querySelector('.stat-title').innerHTML = `<img src="static/trophy2.png" class="stat-icon"> ${getTranslation('statWinRate')}`;
            statItems[2].querySelector('.stat-value-group').innerHTML = `<div class="stat-value">${parseFloat(stats['Win Rate %']).toFixed(0)}%</div>`;
        }

        // Update the Account Check section on refresh
        // Update the Account Check section on refresh
        renderOrUpdateAccountCheck(accountCheckData, headerContainer.querySelector('.avatar-wrapper'));
    }

    function renderPlayerStats(data) {
        const { profile, stats, map_stats, match_history, map_elo_changes, account_check } = data;

        const isRefresh = !!playerOutput.querySelector('.player-header-container');
        let headerContainer;

        if (isRefresh) {
            headerContainer = playerOutput.querySelector('.player-header-container');
            updatePlayerHeaderDOM(headerContainer, profile, stats, account_check);
            playerOutput.querySelectorAll(':scope > *:not(.player-header-container)').forEach(el => el.remove());
        } else {
            playerOutput.innerHTML = ''; // Clear initial spinner
            const saneNickname = sanitizeHTML(profile.nickname);
            headerInput.placeholder = saneNickname;

            headerContainer = document.createElement('div');
            headerContainer.className = 'player-header-container';

            const mainStatsWrapper = document.createElement('div');
            mainStatsWrapper.className = 'main-stats-wrapper';
            mainStatsWrapper.appendChild(createAvatarWithLevelIcon(profile.avatar, profile.cs2_level));

            const info = document.createElement('div');
            info.id = 'player-info';

            const rank = profile.global_rank;
            const region = profile.region;
            let rankBadgeHTML = '';
            let globalRankDisplayHTML = '';

            if (rank && rank <= 1000) {
                const regionText = region && region !== 'All' ? ` (${region.toUpperCase()})` : '';
                let rankClass = 'rank-standard';
                if (rank == 1) rankClass = 'rank-1'; else if (rank == 2) rankClass = 'rank-2'; else if (rank == 3) rankClass = 'rank-3';

                rankBadgeHTML = `<div class="rank-badge-container ${rankClass}">
                    <span class="rank-badge-text">#${rank}${regionText}</span>
                    <svg class="rank-badge-icon" viewBox="0 0 24 24">
                        <path class="badge-icon-background" d="M12 24c6.627 0 12-5.373 12-12S18.627 0 12 0 0 5.373 0 12s5.373 12 12 12"></path>
                        <path class="badge-icon-wreath" d="${badgeWreathPath}"></path>
                    </svg>
                </div>`;
            } else if (rank) {
                globalRankDisplayHTML = `<span class="player-global-rank" title="Global Rank #${formatNumber(rank)}"><img src="static/globe.svg" alt="World Rank"> #${formatNumber(rank)}</span>`;
            }

            const statusMap = { ingame: 'steamStatusIngame', online: 'steamStatusOnline', offline: 'steamStatusOffline' };
            const statusClass = profile.steam_status?.status || 'offline';
            const statusKey = statusMap[statusClass] || 'steamStatusOffline';
            const statusText = getTranslation(statusKey);
            const statusIndicatorHTML = `
                <span class="steam-status-indicator">
                    <span class="status-dot ${statusClass}"></span>
                    <span class="status-tooltip">${statusText}</span>
                </span>`;

            const playerLevel = profile.cs2_level || 1;
            const levelBenchmarks = BENCHMARKS[playerLevel] || BENCHMARKS[1];

            info.innerHTML = `
            <div class="name-elo-container">
                <div class="name-flag-group">
                    <img src="static/flags/${profile.country ? sanitizeHTML(profile.country.toLowerCase()) : 'un'}.png" alt="${sanitizeHTML(profile.country)||'N/A'}" class="flag-img" onerror="this.src='static/flags/un.png';">
                    <a class="player-nickname-link" href="https://steamcommunity.com/profiles/${profile.steam_id_64}" target="_blank" rel="noopener noreferrer" title="View Steam Profile">${saneNickname}</a>
                    ${statusIndicatorHTML}
                    ${rankBadgeHTML}
                    <a href="https://www.faceit.com/en/players/${encodeURIComponent(profile.nickname)}" target="_blank" rel="noopener noreferrer" class="faceit-link" title="View on Faceit"><img src="static/faceit.svg" alt="Faceit Profile" style="width:16px;height:16px;"></a>
                </div>
                <div class="elo-rank-group">
                    <span class="player-elo">${profile.cs2_elo ? formatNumber(profile.cs2_elo) + ' ELO' : 'N/A ELO'}</span>
                    ${globalRankDisplayHTML}
                </div>
            </div>
            <div class="stats-container">
                <div class="stat-item">
                    <div class="stat-title"><img src="static/crosshair.png" class="stat-icon"> ${getTranslation('statKD')}</div>
                    <div class="stat-value-group">
                        <div class="stat-value">${parseFloat(stats['K/D Ratio']).toFixed(2)}</div>
                        ${createComparisonIndicatorHTML(parseFloat(stats['K/D Ratio']), levelBenchmarks.kd, 'K/D', playerLevel)}
                    </div>
                </div>
                <div class="stat-item">
                    <div class="stat-title"><img src="static/headshot.png" class="stat-icon"> ${getTranslation('statHS')}</div>
                    <div class="stat-value-group">
                        <div class="stat-value">${parseFloat(stats['Headshots %']).toFixed(0)}%</div>
                        ${createComparisonIndicatorHTML(parseFloat(stats['Headshots %']), levelBenchmarks.hs, 'HS%', playerLevel, true)}
                    </div>
                </div>
                <div class="stat-item">
                    <div class="stat-title"><img src="static/trophy2.png" class="stat-icon"> ${getTranslation('statWinRate')}</div>
                    <div class="stat-value-group">
                        <div class="stat-value">${parseFloat(stats['Win Rate %']).toFixed(0)}%</div>
                    </div>
                </div>
            </div>`;
            mainStatsWrapper.appendChild(info);
            headerContainer.appendChild(mainStatsWrapper);

            renderOrUpdateAccountCheck(account_check, mainStatsWrapper.querySelector('.avatar-wrapper'));

            const refreshBtn = document.createElement('button');
            refreshBtn.id = 'refresh-stats-btn';
            refreshBtn.title = 'Refresh Stats';
            refreshBtn.innerHTML = `<img src="static/refresh.svg" alt="Refresh Stats" onerror="this.style.display='none'">`;
            refreshBtn.addEventListener('click', () => {renderOrUpdateAccountCheck(account_check, mainStatsWrapper.querySelector('.avatar-wrapper'));
                if (currentNickname && !refreshBtn.disabled) {
                    fetchStats(currentNickname);
                }
            });
            headerContainer.appendChild(refreshBtn);
            playerOutput.appendChild(headerContainer);
        }

        playerOutput.appendChild(createLevelProgressBar(profile.cs2_elo, profile.cs2_level));

        const eloChartSection = document.createElement('div');
        eloChartSection.className = 'elo-chart-section';
        eloChartSection.innerHTML = `
            <h2 class="elo-chart-title" id="elo-chart-title"></h2>
            <div class="elo-chart-controls">
                <button class="chart-period-btn" data-games="10">10</button>
                <button class="chart-period-btn" data-games="25">25</button>
                <button class="chart-period-btn" data-games="50">50</button>
            </div>
            <div class="elo-chart-container">
                <canvas id="elo-chart-canvas"></canvas>
                <div id="chart-selection-tooltip"></div>
            </div>
        `;
        playerOutput.appendChild(eloChartSection);

        const isMobile = window.innerWidth <= 600;
        const defaultGames = isMobile ? 25 : 50; // Default to 50 (Max)
        renderEloChart(match_history, defaultGames);

        eloChartSection.querySelectorAll('.chart-period-btn').forEach(btn => {
            btn.classList.toggle('active', parseInt(btn.dataset.games, 10) === defaultGames);
        });

        eloChartSection.querySelector('.elo-chart-controls').addEventListener('click', (e) => {
            if (e.target.matches('.chart-period-btn')) {
                const numGames = parseInt(e.target.dataset.games, 10);

                eloChartSection.querySelectorAll('.chart-period-btn').forEach(btn => btn.classList.remove('active'));
                e.target.classList.add('active');

                renderEloChart(match_history, numGames);
            }
        });

        const newStatsContent = renderNewStats(stats, map_stats, match_history, map_elo_changes);
        playerOutput.appendChild(newStatsContent);
        const matchHistoryPlaceholder = document.createElement('div');
        matchHistoryPlaceholder.id = 'match-history-placeholder';
        playerOutput.appendChild(matchHistoryPlaceholder);
        initializeMatchHistory(profile.player_id, match_history);
    }

async function fetchStats(nickname) {
        if (!nickname) return;

        // --- NEW: Record the absolute start time ---
        const startTime = performance.now();
        let t1_responded, t2_parsed, t3_images, t4_rendered; // --- NEW: Timer checkpoints ---
        
        console.log(`%cfetchStats: Starting for "${nickname}"...`, 'color: #88aaff; font-weight: bold;');

        showErrorMessage('');

        const playerHeaderContainer = playerOutput.querySelector('.player-header-container');
        const isRefresh = !!playerHeaderContainer && currentNickname === nickname;

        mainInput.value = '';
        headerInput.value = '';

        const urlMatch = nickname.match(/^https?:\/\/(www\.)?faceit\.com\/[a-zA-Z-]+\/players\/([a-zA-Z0-9-_]+)/);
        const finalNickname = (urlMatch && urlMatch[2]) ? urlMatch[2] : nickname;
        currentNickname = finalNickname;

        if (isRefresh) {
            const refreshBtn = document.getElementById('refresh-stats-btn');
            if (refreshBtn) {
                refreshBtn.classList.add('is-loading');
                refreshBtn.disabled = true;
            }
            const oldContent = playerOutput.querySelectorAll(':scope > *:not(.player-header-container)');
            oldContent.forEach(el => el.remove());
            const spinnerWrapper = document.createElement('div');
            spinnerWrapper.className = 'spinner-wrapper';
            spinnerWrapper.innerHTML = '<div class="details-spinner"></div>';
            playerOutput.appendChild(spinnerWrapper);
        } else {
            setupResultsView();
            showView('player-search-view');
            showButtonSpinner();

            // CHECK: If we already have a player shown, just fade them out.
            // CHECK: If we already have a player shown, fade out and add overlay spinner
            if (playerOutput.querySelector('.player-header-container')) {
                playerOutput.style.opacity = '0.4'; // Fade content
                playerOutput.style.pointerEvents = 'none'; // Block clicks

                // Create and append the floating spinner 
                const spinner = document.createElement('div');
                spinner.id = 'transition-spinner';
                spinner.className = 'transition-spinner';
                spinner.innerHTML = '<div class="details-spinner"></div>';
                document.body.appendChild(spinner);

            } else {
                // Only show the standard spinner if the page is empty (first search)
                playerOutput.innerHTML = `<div class="spinner-wrapper"><div class="details-spinner"></div></div>`;
            }

            playerOutput.classList.remove('hidden');
            playerSearchView.classList.add('hidden');
            featuredPlayersContainer.classList.add('hidden');
        }

        try {
            // --- Checkpoint 1: Right before the API call ---
            const response = await fetch(`${API_BASE_URL}/player/details/${encodeURIComponent(finalNickname)}`);
            
            // --- Checkpoint 2: Got the response from the server ---
            t1_responded = performance.now();
            const serverResponseTime = (t1_responded - startTime);

            if (!response.ok) {
                if (response.status === 404) {
                    try {
                        const suggestionsResponse = await fetch(`${API_BASE_URL}/suggest/players/${encodeURIComponent(finalNickname)}`);
                        if (suggestionsResponse.ok) {
                            const suggestions = await suggestionsResponse.json();
                            if (suggestions.length > 0) { displaySuggestions(suggestions); } else { showErrorMessage(getTranslation('errorPlayerNotFound')); }
                        }
                    } catch (e) { showErrorMessage(getTranslation('errorPlayerNotFound')); }
                } else {
                    const errorData = await response.json().catch(() => ({ detail: getTranslation('errorAPIComm') }));
                    showErrorMessage(getTranslation(errorData.detail) || errorData.detail);
                }
                document.title = originalTitle;
                lastPlayerData = null; // Clear data on error
                throw new Error(getTranslation('errorFailedToFetch'));
            }

            const data = await response.json();
            
            // --- Checkpoint 3: Parsed the JSON data ---
            t2_parsed = performance.now();
            const jsonParseTime = (t2_parsed - t1_responded);

            lastPlayerData = data; // Store the data on success

            const { profile, match_history, map_stats } = data;
            const saneNickname = sanitizeHTML(profile.nickname);
            document.title = `${saneNickname} - ${originalTitle}`;

            await awaitImages([
                profile.avatar,
                `static/level${profile.cs2_level || 0}.svg`,
                `static/flags/${profile.country ? profile.country.toLowerCase() : 'un'}.png`,
                ...match_history.flatMap(match => match.details?.mapName ? [`static/maps/${match.details.mapName.replace('de_', '').toLowerCase()}.png`, `static/maps/icons/${match.details.mapName.replace('de_', '').toLowerCase()}_icon.webp`] : []),
                ...map_stats.slice(0, 5).map(map => `static/maps/icons/${map.name.toLowerCase()}_icon.webp`)
            ]);
            
            // --- Checkpoint 4: Preloaded all critical images ---
            t3_images = performance.now();
            const imagePreloadTime = (t3_images - t2_parsed);

            // --- ADD THIS BLOCK ---
            // ...
    
            // 1. Remove the floating spinner if it exists
            const overlaySpinner = document.getElementById('transition-spinner');
            if (overlaySpinner) overlaySpinner.remove();

            // 2. Restore opacity
            playerOutput.style.opacity = '1';
            playerOutput.style.pointerEvents = 'auto';

            renderPlayerStats(data);
            // ...
            // ----------------------

            renderPlayerStats(data);
            
            // --- Checkpoint 5: Rendered all stats on page ---
            t4_rendered = performance.now();
            const renderTime = (t4_rendered - t3_images);
            const totalDuration = (t4_rendered - startTime);

            // --- NEW: DETAILED PERFORMANCE LOG ---
            console.groupCollapsed(`%cLoad Report for "${finalNickname}" (Total: ${totalDuration.toFixed(0)} ms)`, 'font-weight: bold; color: #48bb78;');
            
            console.group("Frontend Timings (Browser)");
            console.log(`JSON Parse:       ${jsonParseTime.toFixed(0)} ms`);
            console.log(`Image Preload:    ${imagePreloadTime.toFixed(0)} ms`);
            console.log(`Render Stats:     ${renderTime.toFixed(0)} ms`);
            console.groupEnd();
            
            console.log(`Total API time:   ${serverResponseTime.toFixed(0)} ms (This is your Pi's total response time)`);
            
            if (data.timings) {
                console.groupCollapsed("Backend Timings (Raspberry Pi Breakdown)");
                console.log(`Get Player ID:    ${data.timings["1_GetPlayerID"].toFixed(0)} ms`);
                console.log(`All Steam/FACEIT: ${data.timings["2_Parallel_APIs"].toFixed(0)} ms`);
                console.log(`Account Check:    ${data.timings["3_AccountCheck"].toFixed(0)} ms`);
                console.log(`Final Processing: ${data.timings["4_Processing"].toFixed(0)} ms`);
                console.log(`---------------------------------`);
                console.log(`%cTotal (Backend):  ${data.timings["TOTAL_BACKEND"].toFixed(0)} ms`, 'font-weight: bold;');
                console.groupEnd();
            } else {
                console.warn("No 'timings' object received from backend. Update your backend to see a detailed breakdown.");
            }
            
            console.groupEnd(); // End main group
            // --- END NEW LOG ---

        } catch (error) {
            const overlaySpinner = document.getElementById('transition-spinner');
            if (overlaySpinner) overlaySpinner.remove();
            console.log(error);
            document.title = originalTitle;
            if (!isRefresh) {
                playerOutput.innerHTML = '';
                playerOutput.classList.add('hidden');
                playerSearchView.classList.remove('hidden');
                featuredPlayersContainer.classList.remove('hidden');
            } else {
                 playerOutput.querySelector('.spinner-wrapper')?.remove();
                 playerOutput.insertAdjacentHTML('beforeend', `<p style="text-align: center; color: var(--loss-color); padding: 2rem;">${getTranslation('errorRefreshFailed')}</p>`);
            }
        } finally {
            hideButtonSpinner();
            const finalRefreshBtn = document.getElementById('refresh-stats-btn');
            if (finalRefreshBtn) {
                finalRefreshBtn.classList.remove('is-loading');
                finalRefreshBtn.disabled = false;
            }
            // All logging is now done in the 'try' block, so we remove it from here.
        }
    }

    function showButtonSpinner() {
        fetchBtn.disabled = true; fetchBtn.innerHTML = `<span class="button-spinner"></span>`;
        headerFetchBtn.disabled = true; headerFetchBtn.innerHTML = `<span class="button-spinner"></span>`;
    }

    function hideButtonSpinner() {
        fetchBtn.disabled = false; fetchBtn.textContent = getTranslation('searchButton');
        headerFetchBtn.disabled = false; headerFetchBtn.textContent = getTranslation('searchButton');
    }

    function displayRandomTeam() {
        const randomTeam = TEAMS[Math.floor(Math.random() * TEAMS.length)];
        const textElement = featuredPlayersContainer.querySelector('p');
        const listElement = featuredPlayersContainer.querySelector('ul');
        if (!textElement || !listElement) return;
        textElement.textContent = getTranslation('featuredPlayersFromTeam', {teamName: sanitizeHTML(randomTeam.name)});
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

    const langMeta = {
        en: { name: 'English', flag: 'gb' },
        ru: { name: 'Русский', flag: 'ru' },
        pl: { name: 'Polski', flag: 'pl' },
        de: { name: 'Deutsch', flag: 'de' },
        cs: { name: 'Čeština', flag: 'cz' },
        fr: { name: 'Français', flag: 'fr' },
        tr: { name: 'Türkçe', flag: 'tr' }
    };

    function updateLanguageSelector(lang) {
        const selectedContainer = document.getElementById('lang-selected');
        if (selectedContainer) {
            const meta = langMeta[lang];
            selectedContainer.innerHTML = `
                <img src="static/flags/${meta.flag}.png" class="lang-flag" alt="${meta.name}">
                <span>${meta.name}</span>
            `;
        }
    }

    function setupLanguageSelector() {
        const selector = document.getElementById('language-selector');
        const optionsContainer = document.getElementById('lang-options');
        if (!selector || !optionsContainer) return;

        let optionsHTML = '';
        for (const [code, meta] of Object.entries(langMeta)) {
            optionsHTML += `
                <div class="lang-option" data-lang="${code}">
                    <img src="static/flags/${meta.flag}.png" class="lang-flag" alt="${meta.name}">
                    <span>${meta.name}</span>
                </div>
            `;
        }
        optionsContainer.innerHTML = optionsHTML;

        selector.addEventListener('click', (e) => {
            e.stopPropagation();
            selector.classList.toggle('open');
        });

        optionsContainer.addEventListener('click', (e) => {
            const option = e.target.closest('.lang-option');
            if (option) {
                setLanguage(option.dataset.lang);
            }
        });

        document.addEventListener('click', () => {
            selector.classList.remove('open');
        });
    }
    
        // --- NEW FUNCTION TO MOVE API STATUS ---
    function handleApiStatusPosition() {
        const apiStatusContainer = document.getElementById('api-status-container');
        const footerElement = document.querySelector('footer');
        if (!apiStatusContainer || !footerElement) return;

        if (window.innerWidth <= 1100) {
            // If screen is small, move to footer (if it's not already there)
            if (apiStatusContainer.parentElement !== footerElement) {
                footerElement.appendChild(apiStatusContainer);
            }
        } else {
            // If screen is large, move back to body (if it's not already there)
            if (apiStatusContainer.parentElement !== document.body) {
                document.body.appendChild(apiStatusContainer);
            }
        }
    }

    // --- Event Listener Setup ---
    function setupEventListeners() {
        setupLanguageSelector();
        const initialLang = getInitialLanguage();
        setLanguage(initialLang); // This will also trigger the first applyTranslations

        checkApiStatus(); // Initial fetch
        setInterval(checkApiStatus, 120000); // Periodic refresh every 2 minutes

        updateResponsiveElements();
        window.addEventListener('resize', updateResponsiveElements);
        
        handleApiStatusPosition();

        tabsContainer.addEventListener('click', (e) => {
            if (e.target.matches('.tab-button')) {
                showView(e.target.dataset.view);
            }
        });

        leaderboardView.addEventListener('click', (e) => {
            if (e.target.matches('.region-selector-btn')) {
                const newRegion = e.target.dataset.region;
                if (newRegion !== currentLeaderboardState.region) {
                    handleRegionClick(newRegion);
                }
            }
        });

        const handleSearch = (inputElement) => {
            const nickname = inputElement.value.trim();
            if (nickname) {
                fetchStats(nickname);
            }
        };

        fetchBtn.addEventListener('click', () => handleSearch(mainInput));
        headerFetchBtn.addEventListener('click', () => handleSearch(headerInput));
        mainInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                handleSearch(mainInput);
            }
        });
        headerInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                handleSearch(headerInput);
            }
        });

        featuredPlayersContainer.addEventListener('click', (e) => {
            if (e.target.matches('a[data-nickname]')) {
                e.preventDefault();
                fetchStats(e.target.dataset.nickname);
            }
        });

        errorMessageEl.addEventListener('click', (e) => {
            const target = e.target.closest('.suggestion-link');
            if (target) {
                e.preventDefault();
                fetchStats(target.dataset.nickname);
            }
        });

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
                
                handleApiStatusPosition();
                
            }, 250);
        });
    }

    // --- Initialize Page ---
    displayRandomTeam();
    setupEventListeners();

    // Remove preloader once everything is set up and ready to be displayed
    document.body.classList.remove('loading');
});
