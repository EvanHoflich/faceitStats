const hostname = window.location.hostname;
const isFile = window.location.protocol === 'file:';
const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
const isWrongPort = isLocal && window.location.port !== '8000';
const API_BASE_URL = (isFile || isWrongPort) ? 'http://localhost:8000/api' : '/api';

async function trackVisit() {
    try {
        await fetch(`${API_BASE_URL}/analytics/visit`, {
            method: 'POST',
            credentials: 'include'
        });
    } catch (e) {
        console.error('Failed to track visit:', e);
    }
}

document.addEventListener('DOMContentLoaded', () => {
    trackVisit();
    const originalTitle = document.title;

    let currentNickname = null;
    let fullGlobalLeaderboard = [];
    let currentLang = 'en';
    let lastApiStatusData = null;
    let lastPlayerData = null;

    let isLoading = false;
    let matchPollingInterval = null;
    let eloChartInstance = null; // Global reference for reactive updates
    let activePlayerFetchController = null;
    const moduleApiClient = window.FaceitModules?.apiClient || null;

    const BCP47_LOCALE_MAP = {
        en: 'en-GB', ru: 'ru-RU', pl: 'pl-PL', de: 'de-DE', cs: 'cs-CZ', fr: 'fr-FR', tr: 'tr-TR'
    };

    const getTranslation = (key, replacements = {}) => {
        let text = translations[currentLang]?.[key] || translations.en?.[key];
        if (!text) {
            console.warn(`Translation key not found: ${key}`);
            return key;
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
        // Re-inject dynamic footer year after translations overwrite innerHTML
        const footerYearSpan = document.querySelector('.footer-year');
        if (footerYearSpan) footerYearSpan.textContent = new Date().getFullYear();
        document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
            el.placeholder = getTranslation(el.dataset.i18nPlaceholder);
        });
        document.querySelectorAll('[data-i18n-content]').forEach(el => {
            el.setAttribute('content', getTranslation(el.dataset.i18nContent));
        });
        document.querySelectorAll('[data-i18n-title]').forEach(el => {
            el.setAttribute('title', getTranslation(el.dataset.i18nTitle));
        });

        updateResponsiveElements();
        if (lastApiStatusData) {
            renderApiStatus(lastApiStatusData);
        }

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

        return 'en';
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

    const ELO_THRESHOLDS = {
        1: 0, 2: 801, 3: 951, 4: 1101, 5: 1251, 6: 1401, 7: 1551, 8: 1701, 9: 1851, 10: 2001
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

        const getSimpleStatus = (rawStatus) => {
            const s = String(rawStatus).toLowerCase();
            if (['operational', 'online'].includes(s)) return { class: 'operational', text: 'Operational' };
            if (['degraded_performance', 'partial_outage', 'degraded', 'rate_limited'].includes(s)) return { class: 'degraded', text: 'Delays' };
            return { class: 'down', text: 'Outage' };
        };

        if (data.faceit) {
            const simpleFaceit = getSimpleStatus(data.faceit.status);

            faceitDot.className = `status-dot ${simpleFaceit.class}`;

            faceitTooltipWrapper.innerHTML = `
                <p class="tooltip-component">
                    <span class="tooltip-component-name">Faceit API:</span>
                    <span class="tooltip-component-status status-color-${simpleFaceit.class}">${simpleFaceit.text}</span>
                </p>
            `;
        }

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
            // Check cache first to avoid "blinking" or unnecessary loading states
            const cachedStatus = localStorage.getItem('api_status_data');
            if (cachedStatus) {
                lastApiStatusData = JSON.parse(cachedStatus);
                renderApiStatus(lastApiStatusData);
            }

            const response = await fetch(`${API_BASE_URL}/status`);
            if (!response.ok) {
                if (response.status === 429) {
                    console.warn('API status check rate-limited. Retrying later.');
                    return;
                }
                throw new Error('API status endpoint failed');
            }
            const data = await response.json();

            // Only update and re-render if the data has changed to prevent "flicker"
            if (JSON.stringify(data) !== JSON.stringify(lastApiStatusData)) {
                lastApiStatusData = data;
                localStorage.setItem('api_status_data', JSON.stringify(data));
                renderApiStatus(lastApiStatusData);
            }
        } catch (error) {
            console.error("Could not fetch API status:", error);
            const faceitDot = document.querySelector('#faceit-status .status-dot');
            const steamDot = document.querySelector('#steam-status .status-dot');
            if (faceitDot) faceitDot.className = 'status-dot error';
            if (steamDot) steamDot.className = 'status-dot error';
        }
    }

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

    // --- Topographic Background (Three.js) ---
    let topoColor = getComputedStyle(document.body).getPropertyValue('--particle-color').trim();
    let topoScene, topoCamera, topoRenderer, topoMaterial, topoPlane;

    function initTopographicBackground() {
        const canvas = document.getElementById('bg-canvas');
        if (!canvas) return;

        topoScene = new THREE.Scene();
        topoCamera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
        topoCamera.position.z = 5;

        topoRenderer = new THREE.WebGLRenderer({
            canvas: canvas,
            alpha: true,
            antialias: true
        });
        topoRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        topoRenderer.setSize(window.innerWidth, window.innerHeight);

        const geometry = new THREE.PlaneGeometry(24, 14, 1, 1);

        topoMaterial = new THREE.ShaderMaterial({
            uniforms: {
                uTime: { value: 0 },
                uColor: { value: new THREE.Color(topoColor) },
                uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) }
            },
            vertexShader: `
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: `
                uniform vec3 uColor;
                uniform float uTime;
                uniform vec2 uResolution;
                varying vec2 vUv;
                
                // Simplex 2D noise
                vec3 permute(vec3 x) { return mod(((x*34.0)+1.0)*x, 289.0); }
                float snoise(vec2 v){
                  const vec4 C = vec4(0.211324865405187, 0.366025403784439,
                           -0.577350269189626, 0.024390243902439);
                  vec2 i  = floor(v + dot(v, C.yy) );
                  vec2 x0 = v -   i + dot(i, C.xx);
                  vec2 i1;
                  i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
                  vec4 x12 = x0.xyxy + C.xxzz;
                  x12.xy -= i1;
                  i = mod(i, 289.0);
                  vec3 p = permute( permute( i.y + vec3(0.0, i1.y, 1.0 ))
                  + i.x + vec3(0.0, i1.x, 1.0 ));
                  vec3 m = max(0.5 - vec3(dot(x0,x0), dot(x12.xy,x12.xy),
                    dot(x12.zw,x12.zw)), 0.0);
                  m = m*m ;
                  m = m*m ;
                  vec3 x = 2.0 * fract(p * C.www) - 1.0;
                  vec3 h = abs(x) - 0.5;
                  vec3 a0 = x - floor(x + 0.5);
                  vec3 r = 1.79284291400159 - 0.85373472095314 * ( a0*a0 + h*h );
                  vec3 g;
                  g.x  = a0.x  * r.x  + h.x  * r.x;
                  g.yz = a0.yz * r.yz + h.yz * r.yz;
                  return 130.0 * dot(m, g);
                }

                void main() {
                    vec2 uv = vUv * 2.0 - 1.0;
                    uv.x *= uResolution.x / uResolution.y;
                    
                    // Domain warping for extra waviness and randomness
                    vec2 warp = uv;
                    warp.x += snoise(uv * 0.4 + uTime * 0.004) * 0.5;
                    warp.y += snoise(uv * 0.3 - uTime * 0.002) * 0.5;
                    
                    // Main noise with ultra-low frequency for slow sweeping ridges
                    float noise = snoise(warp * 0.2 + uTime * 0.001);
                    noise += 0.4 * snoise(warp * 0.5 - uTime * 0.0005);
                    noise += 0.2 * snoise(warp * 1.0 + uTime * 0.0002);
                    
                    // Map to very few levels for an ultra-minimal look
                    float v = (noise + 1.8) * 1.8; 
                    
                    float f = fract(v);
                    float grad = fwidth(v);
                    
                    // Ultra-sharp lines matching the reference
                    float line = smoothstep(grad * 1.5, grad * 0.5, abs(f - 0.5));
                    
                    // Subtle transparency modulation - reduced for less distraction
                    float alpha = line * 0.18;
                    
                    // Subtle premium glow - reduced
                    alpha += smoothstep(grad * 6.0, grad * 1.0, abs(f - 0.5)) * 0.02;
                    
                    gl_FragColor = vec4(uColor, alpha);
                }
            `,
            transparent: true,
            side: THREE.DoubleSide
        });

        topoPlane = new THREE.Mesh(geometry, topoMaterial);
        topoScene.add(topoPlane);

        window.addEventListener('resize', () => {
            topoCamera.aspect = window.innerWidth / window.innerHeight;
            topoCamera.updateProjectionMatrix();
            topoRenderer.setSize(window.innerWidth, window.innerHeight);
            topoMaterial.uniforms.uResolution.value.set(window.innerWidth, window.innerHeight);
        });

        const randomOffset = Math.random() * 10000;
        const animateTopo = (time) => {
            topoMaterial.uniforms.uTime.value = (time * 0.001) + randomOffset;
            topoRenderer.render(topoScene, topoCamera);
            requestAnimationFrame(animateTopo);
        };
        requestAnimationFrame(animateTopo);
    }

    initTopographicBackground();

    themeToggleBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const isLight = document.documentElement.classList.toggle('light-mode');
            const newTheme = isLight ? 'light' : 'dark';
            localStorage.setItem('theme', newTheme);
            updateThemeAssets(newTheme);
            if (topoMaterial) {
                const newTopoColor = getComputedStyle(document.body).getPropertyValue('--particle-color').trim();
                topoMaterial.uniforms.uColor.value.set(newTopoColor);
            }

            // Update Elo Chart Color if it exists
            if (eloChartInstance) {
                const newTextColor = isLight ? '#000000' : '#a0aec0';
                const newBorderColor = getComputedStyle(document.documentElement).getPropertyValue('--border-color').trim();
                const newLineColor = isLight ? '#000000' : '#a0aec0';

                // Update Axis & Grid Colors
                if (eloChartInstance.options.scales) {
                    if (eloChartInstance.options.scales.x) {
                        eloChartInstance.options.scales.x.ticks.color = newTextColor;
                    }
                    if (eloChartInstance.options.scales.y) {
                        eloChartInstance.options.scales.y.ticks.color = newTextColor;
                        eloChartInstance.options.scales.y.title.color = newTextColor;
                        eloChartInstance.options.scales.y.grid.color = newBorderColor;
                    }
                }

                // Update Dataset: Line Color & Background Gradient
                if (eloChartInstance.data.datasets[0]) {
                    eloChartInstance.data.datasets[0].borderColor = newLineColor;
                    eloChartInstance.data.datasets[0].pointBackgroundColor = newTextColor;

                    // Recreate Gradient
                    const ctx = eloChartInstance.ctx;
                    if (ctx) {
                        const gradient = ctx.createLinearGradient(0, 0, 0, 250);
                        gradient.addColorStop(0, `${newTextColor}40`);
                        gradient.addColorStop(1, `${newTextColor}00`);
                        eloChartInstance.data.datasets[0].backgroundColor = gradient;
                    }
                }
                eloChartInstance.update();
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
            return Promise.race([
                new Promise((resolve) => {
                    const img = new Image();
                    img.onload = resolve;
                    img.onerror = resolve;
                    img.src = url;
                }),
                new Promise(resolve => setTimeout(resolve, 800)) // Reduced from 3s to 800ms timeout per image
            ]);
        });
        return Promise.all(promises);
    }

    function preloadImages() {
        const imageUrls = ['static/user.jpg', 'static/maps/unknown.png', 'static/maps/icons/unknown_icon.webp', 'static/flags/un.png', 'static/steam.svg', 'static/faceit.svg', 'static/globe.svg', 'static/crosshair.png', 'static/headshot.png', 'static/trophy2.png', 'static/fire.png', 'static/sun.svg', 'static/dark.png', 'static/refresh.svg'];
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

        const sanitizedIsoString = isoString.replace(/(\.\d+)/, '');

        const now = new Date();
        const past = new Date(sanitizedIsoString);

        if (isNaN(past.getTime())) {
            console.error("Invalid date string provided to formatTimeAgo:", isoString);
            return getTranslation('timeJustNow');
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
        const mobileEl = document.getElementById('last-updated-timestamp');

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
    const showErrorMessage = (message) => {
        if (!message) {
            errorMessageEl.innerHTML = '';
            errorMessageEl.classList.remove('visible');
            return;
        }

        // Professional Redesign: Heading + Subtext
        const isNotFound = message === getTranslation('errorPlayerNotFound');
        const headingText = isNotFound ? 'Player not found' : 'Player not found, please try again';
        const subtextContent = isNotFound ? 'Please check the spelling or try searching for another nickname.' : '';

        errorMessageEl.innerHTML = `
            <div class="error-content animate-fade-in-up">
                <div class="error-icon-wrapper">
                    <div class="error-icon-circle"></div>
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" class="error-icon-svg">
                        <path fill-rule="evenodd" d="M9.401 3.003c1.155-2 4.043-2 5.197 0l7.355 12.748c1.154 2-.29 4.5-2.599 4.5H4.645c-2.309 0-3.752-2.5-2.598-4.5L9.4 3.003zM12 8.25a.75.75 0 01.75.75v3.75a.75.75 0 01-1.5 0V9a.75.75 0 01.75-.75zm0 8.25a.75.75 0 100-1.5.75.75 0 000 1.5z" clip-rule="evenodd" />
                    </svg>
                </div>
                <h2 class="error-heading">
                    ${headingText}
                </h2>
                ${subtextContent ? `<p class="error-subtext">${subtextContent}</p>` : ''}
            </div>
        `;
        errorMessageEl.classList.add('visible');
    };

    const renderLoadingSkeletons = () => {
        const mod = window.FaceitModules;
        if (mod?.skeletons?.show) {
            mod.skeletons.show();   // full-page shimmer skeleton
        } else if (playerOutput) {
            // Minimal fallback if module hasn't loaded yet
            playerOutput.innerHTML = '';
            playerOutput.classList.remove('hidden');
        }
    };

    // Delegated listener for suggestion chips in error messages
    errorMessageEl.addEventListener('click', (e) => {
        const chip = e.target.closest('.suggestion-chip');
        if (chip) {
            e.preventDefault();
            const nickname = chip.getAttribute('data-nickname');
            if (nickname) {
                console.log(`[SuggestionClick] Searching for: ${nickname}`);
                fetchStats(nickname);
            }
        }
    });

    let lastPlayerPageViewTime = 0;


    // --- Navbar Scroll Logic ---
    let isTransitioningOut = false;
    let wasScrolled = false;

    window.addEventListener('scroll', () => {
        const header = document.getElementById('main-header');
        const isLeaderboardActive = document.body.classList.contains('leaderboard-active');
        const isScrolled = window.scrollY > 0;

        if (isScrolled && !wasScrolled) {
            // Initial transition to scrolled state
            header.classList.add('scrolled');
            if (isTransitioningOut) {
                isTransitioningOut = false;
                header.classList.remove('transitioning-out');
            }
            wasScrolled = true;

            // On leaderboard page, handle region selector cloning once
            if (isLeaderboardActive) {
                header.classList.add('leaderboard-scrolled');
                setupHeaderRegionSelector();
            }
        } else if (!isScrolled && wasScrolled) {
            // Transition back to top
            header.classList.remove('scrolled', 'leaderboard-scrolled');
            header.classList.add('transitioning-out');
            isTransitioningOut = true;
            wasScrolled = false;

            // Remove the transitioning class after the CSS transition finishes
            setTimeout(() => {
                header.classList.remove('transitioning-out');
                isTransitioningOut = false;
            }, 350);

            const headerRegionContainer = document.getElementById('header-region-container');
            if (headerRegionContainer) {
                headerRegionContainer.innerHTML = '';
            }
        }
    }, { passive: true });

    function setupHeaderRegionSelector() {
        const regionSelector = document.getElementById('region-selector');
        const headerRegionContainer = document.getElementById('header-region-container');

        if (regionSelector && headerRegionContainer && !headerRegionContainer.querySelector('.region-selector-container')) {
            const clone = regionSelector.cloneNode(true);
            clone.id = 'region-selector-header';
            headerRegionContainer.appendChild(clone);

            clone.querySelectorAll('.region-selector-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    handleRegionClick(btn.dataset.region);
                    clone.querySelectorAll('.region-selector-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    updateRegionIndicator(clone, btn);
                });
            });

            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    const activeBtn = clone.querySelector('.region-selector-btn.active');
                    if (activeBtn) updateRegionIndicator(clone, activeBtn);
                });
            });
        }
    }

    function updateRegionIndicator(container, activeBtn) {
        const indicator = container.querySelector('.region-active-indicator');
        if (indicator && activeBtn) {
            indicator.style.width = `${activeBtn.offsetWidth}px`;
            indicator.style.left = `${activeBtn.offsetLeft}px`;
        }
    }

    function setupResultsView() {
        if (resultsAreVisible) return;
        document.body.classList.add('results-shown');
        headerTabsContainer.appendChild(tabsContainer);
        resultsAreVisible = true;
    }

    function showView(viewId) {
        window.scrollTo(0, 0); // Always reset scroll to top when switching views

        // Stop polling if leaving player view (or just stop and restart if needed, but safe to stop here)
        if (viewId !== 'player-search-view') {
            stopMatchPolling();
        }

        const views = ['player-search-view', 'leaderboard-view'];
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

            const lastSearchedPlayer = sessionStorage.getItem('lastSearchedPlayer');

            if (isLoading) {
                document.body.classList.remove('search-centered-mode');
                playerSearchView.classList.add('hidden');
                featuredPlayersContainer.classList.add('hidden');
            } else if (!playerOutput.classList.contains('hidden')) {
                document.body.classList.remove('search-centered-mode');
                playerSearchView.classList.add('hidden');
                featuredPlayersContainer.classList.add('hidden');
            } else if (lastSearchedPlayer) {
                fetchStats(lastSearchedPlayer);
            } else {
                document.title = originalTitle;
                document.body.classList.add('search-centered-mode');
                playerSearchView.classList.remove('hidden');
                featuredPlayersContainer.classList.remove('hidden');
            }
        }
        else if (viewId === 'leaderboard-view') {
            document.body.classList.remove('search-centered-mode');
            document.title = originalTitle;
            setupResultsView();
            playerOutput.classList.add('hidden');
            playerSearchView.classList.add('hidden');
            featuredPlayersContainer.classList.add('hidden');
            leaderboardOutput.classList.remove('hidden');
            leaderboardView.classList.remove('hidden');
            showErrorMessage(''); // Clear any lingering search errors

            // Ensure the region selector exists before we try to handle region clicks
            if (!document.getElementById('region-selector')) {
                buildLeaderboardShell(currentLeaderboardState.region);
            }

            handleRegionClick(currentLeaderboardState.region);
        }
        updateResponsiveElements();
    }

    async function trackLeaderboardView(region) {
        try {
            await fetch(`${API_BASE_URL}/analytics/event`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ type: 'Leaderboard View', details: region })
            });
        } catch (e) {
            console.error("Error tracking leaderboard view:", e);
        }
    }

    function buildLeaderboardShell(region) {
        const regionKeyMap = { All: 'regionAll', EU: 'regionEU', NA: 'regionNA', SA: 'regionSA', OCE: 'regionOCE', SEA: 'regionSEA' };
        const displayRegionName = getTranslation(regionKeyMap[region] || region.toUpperCase());
        const leaderboardTitleText = getTranslation('leaderboardTitle', { regionName: sanitizeHTML(displayRegionName) });

        leaderboardView.innerHTML = `
            <div class="region-selector-container" id="region-selector">
                <div class="region-active-indicator" id="region-indicator"></div>
                ${Object.keys(regionKeyMap).map((r) => `<button class="region-selector-btn ${r === region ? 'active' : ''}" data-region="${r}">${r}</button>`).join('')}
            </div>`;

        // Small delay to ensure browser has calculated button widths
        setTimeout(() => {
            updateRegionIndicator();

            // If already scrolled when building, immediately populate header
            if (window.scrollY > 0) {
                const regionSelector = document.getElementById('region-selector');
                const headerRegionContainer = document.getElementById('header-region-container');
                const header = document.getElementById('main-header');

                if (regionSelector && headerRegionContainer) {
                    headerRegionContainer.innerHTML = '';
                    const clone = regionSelector.cloneNode(true);
                    clone.id = 'region-selector-header'; // Prevent duplicate ID
                    headerRegionContainer.appendChild(clone);

                    clone.querySelectorAll('.region-selector-btn').forEach(btn => {
                        btn.addEventListener('click', () => {
                            handleRegionClick(btn.dataset.region);

                            // Manually update clone active state
                            clone.querySelectorAll('.region-selector-btn').forEach(b => b.classList.remove('active'));
                            btn.classList.add('active');

                            const indicator = clone.querySelector('.region-active-indicator');
                            if (indicator) {
                                indicator.style.width = `${btn.offsetWidth}px`;
                                indicator.style.left = `${btn.offsetLeft}px`;
                            }
                        });
                    });

                    header.classList.add('leaderboard-scrolled');

                    // Update indicator position for the clone
                    requestAnimationFrame(() => {
                        requestAnimationFrame(() => {
                            const cloneIndicator = clone.querySelector('.region-active-indicator');
                            const activeBtn = clone.querySelector('.region-selector-btn.active');
                            if (cloneIndicator && activeBtn) {
                                cloneIndicator.style.width = `${activeBtn.offsetWidth}px`;
                                cloneIndicator.style.left = `${activeBtn.offsetLeft}px`;
                            }
                        });
                    });
                }
            }
        }, 0);

        const podiumContainer = leaderboardOutput.querySelector('#leaderboard-podium-container');
        const tableContainer = leaderboardOutput.querySelector('#leaderboard-table-container');

        if (podiumContainer) podiumContainer.innerHTML = '';
        if (tableContainer) tableContainer.innerHTML = `<div class="spinner-wrapper"><div class="details-spinner"></div></div>`;
    }

    function updateRegionIndicator() {
        const container = document.getElementById('region-selector');
        const activeBtn = container?.querySelector('.region-selector-btn.active');
        const indicator = document.getElementById('region-indicator');

        if (activeBtn && indicator) {
            indicator.style.width = `${activeBtn.offsetWidth}px`;
            indicator.style.left = `${activeBtn.offsetLeft}px`;
        }
    }

    function handleRegionClick(region) {
        // Build shell ONLY if it's missing (e.g. first load)
        const selector = document.getElementById('region-selector');
        if (!selector) {
            buildLeaderboardShell(region);
        } else {
            // Update active class immediately for animation without rebuilding HTML
            const buttons = selector.querySelectorAll('.region-selector-btn');
            buttons.forEach(btn => btn.classList.toggle('active', btn.dataset.region === region));
            updateRegionIndicator();

            // Also update the navbar clone if it exists
            const headerRegionContainer = document.getElementById('header-region-container');
            const headerSelector = headerRegionContainer?.querySelector('.region-selector-container');
            if (headerSelector) {
                const headerButtons = headerSelector.querySelectorAll('.region-selector-btn');
                headerButtons.forEach(btn => btn.classList.toggle('active', btn.dataset.region === region));

                // Update the header indicator with proper timing
                requestAnimationFrame(() => {
                    const headerIndicator = headerSelector.querySelector('.region-active-indicator');
                    const headerActiveBtn = headerSelector.querySelector('.region-selector-btn.active');
                    if (headerIndicator && headerActiveBtn) {
                        headerIndicator.style.width = `${headerActiveBtn.offsetWidth}px`;
                        headerIndicator.style.left = `${headerActiveBtn.offsetLeft}px`;
                    }
                });
            }
        }

        showErrorMessage('');
        currentLeaderboardState = { region, limit: INITIAL_DISPLAY_LIMIT, offset: 0, data: [], isLoading: false, isLastPage: false };
        fetchRankings(true);
        trackLeaderboardView(region);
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
            if (currentLeaderboardState.region === 'All') {
                const { limit, offset } = currentLeaderboardState;
                const response = await fetch(`${API_BASE_URL}/rankings/all?limit=${limit}&offset=${offset}`);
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

                currentLeaderboardState.offset = currentLeaderboardState.data.length;

                // Server returns top 1000 for 'All' as well
                currentLeaderboardState.isLastPage = newPlayers.length < limit || currentLeaderboardState.offset >= 1000;

                // View check: only render if we are still on leaderboard-view
                if (document.body.classList.contains('leaderboard-active')) {
                    renderRankings(currentLeaderboardState.data, true, currentLeaderboardState.isLastPage);
                }
            } else {
                if (isNewFetch) {
                    fullGlobalLeaderboard = [];
                    currentLeaderboardState.data = [];
                    currentLeaderboardState.offset = 0;
                }

                const { region, limit } = currentLeaderboardState;
                const offset = currentLeaderboardState.offset;

                const response = await fetch(`${API_BASE_URL}/rankings/${region}?limit=${limit}&offset=${offset}`);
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

                currentLeaderboardState.offset = currentLeaderboardState.data.length;

                const isLastPage = newPlayers.length < limit || currentLeaderboardState.offset >= 1000;
                currentLeaderboardState.isLastPage = isLastPage;

                // View check: only render if we are still on leaderboard-view
                if (document.body.classList.contains('leaderboard-active')) {
                    renderRankings(currentLeaderboardState.data, true, isLastPage);
                }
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
        const podiumOrder = [p2, p1, p3];

        const podiumHTML = podiumOrder.map((player, index) => {
            const rank = player.position;
            const nickname = sanitizeHTML(player.nickname);
            const avatar = sanitizeHTML(player.avatar) || 'static/user.jpg';
            const eloText = getTranslation('podiumElo', { elo: formatNumber(player.faceit_elo) });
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

            let weeklyChangeHTML = '';
            if (player.weekly_change !== null && player.weekly_change !== undefined) {
                if (player.weekly_change > 0) {
                    weeklyChangeHTML = `<div class="podium-week-change up">▲ ${player.weekly_change}</div>`;
                } else if (player.weekly_change < 0) {
                    weeklyChangeHTML = `<div class="podium-week-change down">▼ ${Math.abs(player.weekly_change)}</div>`;
                } else {
                    // Show neutral 0 if desired, or keep hidden. User noted #1 was missing it, likely 0.
                    // Let's hide if 0 to keep it clean, unless user specifically asked.
                    // But maybe they *want* to see (0) if they asked? I'll hide for now as standard.
                    // Actually, if they complained #1 is missing it, maybe they *want* to see consistency.
                    // I will add a neutral 0 just in case that's what "missing" meant.
                    weeklyChangeHTML = `<div class="podium-week-change neutral">-</div>`;
                }
            }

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
                        ${weeklyChangeHTML}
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
                fetchStats(nickname);
                window.scrollTo({ top: 0, behavior: 'smooth' });
            });
        });
    }

    function renderRankings(playersToRender, isNew, isLastPage) {
        const tableContainer = leaderboardOutput.querySelector('#leaderboard-table-container');
        const podiumContainer = leaderboardOutput.querySelector('#leaderboard-podium-container');

        const isDesktop = window.innerWidth > 900;

        const screenWidth = window.innerWidth;
        let rankHeaderText;
        let weekChangeHeaderText;

        if (screenWidth < 900) {
            rankHeaderText = '#';
            weekChangeHeaderText = getTranslation('leaderboardHeaderWeekChange');
        } else {
            rankHeaderText = getTranslation('leaderboardHeaderRank');
            weekChangeHeaderText = 'WEEKLY CHANGE';
        }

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
            tableContainer.innerHTML = `
                <div id="last-updated-timestamp" class="leaderboard-timestamp hidden"></div>
                <div class="leaderboard-container">
                <div class="leaderboard-table-wrapper"><table class="leaderboard-table"><thead><tr>
                <th>${rankHeaderText}</th>
                <th>${weekChangeHeaderText}</th>
                <th>${getTranslation('leaderboardHeaderPlayer')}</th>
                <th>${getTranslation('leaderboardHeaderLevel')}</th>
                <th>${getTranslation('leaderboardHeaderElo')}</th>
            </tr></thead><tbody></tbody></table></div></div>`;
        }

        let tbody = tableContainer.querySelector('tbody');
        if (!tbody) return;

        if (isNew) {
            tbody.innerHTML = '';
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

        tbody.innerHTML = rowsHTML;

        addShowMoreButton(isLastPage, tableContainer);

        tbody.querySelectorAll('tr').forEach((row) => {
            row.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const nickname = row.dataset.nickname;
                if (nickname) {
                    fetchStats(nickname);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                }
            });
        });

        // Ensure timestamp is updated after rendering table
        updateTimestampDisplay();
    }

    function addShowMoreButton(isLastPage, container) {
        let showMoreBtn = container.querySelector('.show-more-btn');
        if (showMoreBtn) showMoreBtn.remove();

        if (!isLastPage) {
            showMoreBtn = document.createElement('button');
            showMoreBtn.className = 'show-more-btn';
            showMoreBtn.textContent = getTranslation('showMore');
            container.querySelector('.leaderboard-container').appendChild(showMoreBtn);
            showMoreBtn.addEventListener('click', () => fetchRankings(false));
        }
    }

    function getPremiereBadgeHTML(profile) {
        // Change: Always return unranked badge if no leetify_stats or invalid rank
        const pRank = profile.leetify_stats ? (profile.leetify_stats.premier_rank || profile.leetify_stats.premier_rating) : null;
        const isHistorical = profile.leetify_stats && profile.leetify_stats.premier_is_historical;
        const pRankNum = Number(pRank);

        const tierColors = {
            grey: { border: '#B0C3D9', bg: '#2D3238' },
            cyan: { border: '#5E98D9', bg: '#1A2A3A' },
            blue: { border: '#4B69FF', bg: '#12193D' },
            purple: { border: '#8847FF', bg: '#21113D' },
            pink: { border: '#D32CE6', bg: '#340B39' },
            red: { border: '#EB4B4B', bg: '#3A1212' },
            gold: { border: '#E4AE39', bg: '#3A2D0E' }
        };

        if (!pRank || pRankNum <= 0) {
            return `<div class="avatar-premiere-badge unranked"><img src="static/ranks/premier_unranked.svg" alt="Unranked" class="premier-unranked-svg"></div>`;
        }

        let tier = 'grey';
        if (pRankNum >= 30000) tier = 'gold';
        else if (pRankNum >= 25000) tier = 'red';
        else if (pRankNum >= 20000) tier = 'pink';
        else if (pRankNum >= 15000) tier = 'purple';
        else if (pRankNum >= 10000) tier = 'blue';
        else if (pRankNum >= 5000) tier = 'cyan';

        const colors = tierColors[tier];
        const formattedElo = formatNumber(pRankNum);

        // Tooltip logic
        const tooltipHTML = isHistorical
            ? `<div class="premier-tooltip">Highest Rank Achieved: ${formatNumber(pRankNum)}</div>`
            : '';

        return `
            <div class="avatar-premiere-badge">
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="10 30 380 130">
                    <path d="M0 0 C0.89 -0.01 1.78 -0.01 2.70 -0.02 C3.69 -0.02 4.68 -0.01 5.69 -0.01 C7.26 -0.02 7.26 -0.02 8.85 -0.02 C12.37 -0.03 15.89 -0.03 19.41 -0.03 C21.93 -0.04 24.44 -0.05 26.96 -0.05 C33.09 -0.07 39.23 -0.08 45.36 -0.08 C50.35 -0.08 55.33 -0.08 60.32 -0.09 C74.45 -0.11 88.58 -0.12 102.71 -0.11 C103.85 -0.11 103.85 -0.11 105.02 -0.11 C106.16 -0.11 106.16 -0.11 107.33 -0.11 C119.70 -0.11 132.06 -0.13 144.43 -0.16 C157.12 -0.19 169.81 -0.20 182.50 -0.20 C189.63 -0.20 196.76 -0.21 203.89 -0.23 C210.59 -0.25 217.29 -0.25 224.00 -0.23 C226.46 -0.23 228.92 -0.23 231.39 -0.25 C234.74 -0.26 238.10 -0.25 241.46 -0.24 C242.44 -0.25 243.42 -0.26 244.43 -0.27 C248.74 -0.22 251.11 -0.15 254.85 2.16 C258.22 5.85 257.98 8.31 257.76 13.25 C257.30 16.24 256.66 19.18 256.01 22.13 C254.39 29.85 253.03 37.58 251.83 45.38 C250.31 55.17 248.54 64.89 246.63 74.62 C244.99 82.99 243.50 91.37 242.11 99.78 C239.67 114.29 239.67 114.29 235.83 117.13 C232.16 119.67 229.75 120.38 225.40 120.38 C224.05 120.38 224.05 120.38 222.68 120.38 C221.69 120.38 220.70 120.38 219.69 120.37 C218.64 120.37 217.59 120.37 216.51 120.38 C212.98 120.38 209.45 120.37 205.92 120.37 C203.40 120.37 200.88 120.37 198.36 120.37 C192.92 120.37 187.48 120.36 182.04 120.36 C174.17 120.35 166.31 120.35 158.44 120.35 C145.68 120.34 132.92 120.34 120.16 120.33 C107.77 120.32 95.37 120.31 82.98 120.31 C82.21 120.31 81.45 120.31 80.66 120.31 C76.83 120.31 73.00 120.30 69.16 120.30 C37.36 120.29 5.56 120.27 -26.23 120.25 C-27.04 117.25 -27.25 115.17 -26.74 112.08 C-26.61 111.27 -26.48 110.46 -26.34 109.62 C-26.20 108.78 -26.06 107.93 -25.91 107.06 C-24.91 101.01 -24.08 94.97 -23.43 88.87 C-22.14 77.29 -20.00 65.85 -17.97 54.39 C-17.29 50.56 -16.62 46.74 -15.95 42.91 C-15.51 40.44 -15.07 37.97 -14.64 35.49 C-14.34 33.81 -14.34 33.81 -14.04 32.09 C-13.01 26.32 -11.92 20.55 -10.76 14.80 C-10.54 13.69 -10.32 12.58 -10.09 11.44 C-8.46 5.45 -6.78 0.01 0 0 Z" fill="${colors.border}" transform="translate(79.23,35.74)"/>
                    <path d="M9.76 6.25 C7.29 20.19 4.81 34.12 2.33 48.05 C1.18 54.52 0.03 60.99 -1.11 67.46 C-2.22 73.70 -3.33 79.94 -4.43 86.17 C-4.86 88.56 -5.28 90.95 -5.71 93.33 C-6.30 96.66 -6.89 99.99 -7.48 103.32 C-7.75 104.81 -7.75 104.81 -8.02 106.34 C-8.18 107.24 -8.34 108.14 -8.50 109.07 C-8.64 109.86 -8.78 110.65 -8.93 111.46 C-9.25 113.11 -9.25 113.11 -9.23 114.25 C21.14 114.34 51.52 114.41 81.90 114.46 C85.49 114.46 89.07 114.47 92.66 114.47 C93.37 114.47 94.08 114.47 94.82 114.48 C106.38 114.49 117.95 114.52 129.51 114.56 C141.37 114.60 153.23 114.62 165.09 114.63 C171.75 114.63 178.42 114.65 185.08 114.68 C191.35 114.70 197.61 114.71 203.88 114.70 C206.19 114.71 208.49 114.71 210.80 114.73 C213.93 114.75 217.07 114.74 220.21 114.73 C221.59 114.75 221.59 114.75 222.99 114.77 C227.98 114.75 227.98 114.75 232.30 112.44 C234.42 109.28 234.97 106.04 235.59 102.36 C235.75 101.51 235.91 100.66 236.07 99.78 C236.43 97.78 236.79 95.78 237.14 93.78 C237.85 89.79 238.57 85.80 239.30 81.81 C240.76 73.73 242.20 65.65 243.62 57.57 C244.37 53.32 245.13 49.07 245.89 44.82 C246.48 41.51 247.06 38.20 247.64 34.89 C247.92 33.33 248.20 31.76 248.48 30.19 C248.87 28.01 249.25 25.82 249.63 23.64 C249.85 22.40 250.07 21.16 250.30 19.89 C250.81 15.89 250.98 12.28 250.76 8.25 C248.05 5.54 245.93 6.01 242.25 5.99 C241.33 6.00 240.40 6.01 239.45 6.01 C238.47 6.01 237.50 6.01 236.49 6.01 C233.19 6.00 229.90 6.01 226.60 6.03 C224.24 6.03 221.89 6.03 219.53 6.02 C213.12 6.02 206.71 6.04 200.30 6.05 C194.29 6.06 188.27 6.06 182.25 6.06 C170.34 6.07 158.42 6.08 146.50 6.10 C134.92 6.12 123.35 6.13 111.77 6.14 C111.05 6.14 110.34 6.14 109.61 6.14 C106.03 6.15 102.45 6.15 98.87 6.15 C69.17 6.17 39.47 6.21 9.76 6.25 Z" fill="${colors.bg}" transform="translate(79.23,35.74)"/>
                    <text x="195" y="100" fill="${colors.border}" font-family="Poppins, sans-serif" font-weight="900" font-size="65" font-style="italic" text-anchor="middle" dominant-baseline="middle">${formattedElo}</text>
                </svg>
                ${tooltipHTML}
            </div>
        `;
    }

    function createAvatarWithLevelIcon(avatarUrl, level, steamId, premiereBadgeHTML = '') {
        const wrapper = document.createElement('div');
        wrapper.className = 'avatar-wrapper';

        // Creation of avatar image (wrapped in link if steamId exists)
        const avatarImg = document.createElement('img');
        avatarImg.src = avatarUrl || 'static/user.jpg';
        avatarImg.alt = 'Player Avatar';
        avatarImg.id = 'player-avatar';
        avatarImg.loading = 'lazy';
        avatarImg.onerror = () => { avatarImg.src = 'static/user.jpg'; };

        if (steamId) {
            const avatarLink = document.createElement('a');
            avatarLink.href = `https://steamcommunity.com/profiles/${steamId}`;
            avatarLink.target = '_blank';
            avatarLink.rel = 'noopener noreferrer';
            avatarLink.title = 'View Steam Profile';
            avatarLink.style.display = 'block'; // Ensure it takes up space

            avatarLink.appendChild(avatarImg);
            wrapper.appendChild(avatarLink);
        } else {
            wrapper.appendChild(avatarImg);
        }

        const levelIcon = document.createElement('img');
        levelIcon.src = `static/level${level >= 1 && level <= 10 ? level : 0}.svg`;
        levelIcon.alt = `Level ${level} icon`;
        levelIcon.className = 'level-icon';
        wrapper.appendChild(levelIcon);

        if (premiereBadgeHTML) {
            const badgeWrapper = document.createElement('div');
            badgeWrapper.innerHTML = premiereBadgeHTML;
            // Append the actual content if it was wrapped in a string
            while (badgeWrapper.firstChild) {
                wrapper.appendChild(badgeWrapper.firstChild);
            }
        }

        return wrapper;
    }
    function createLevelProgressBar(playerElo, playerLevel) {
        const eloRanges = [
            { level: 1, min: 1, max: 500 },
            { level: 2, min: 501, max: 750 },
            { level: 3, min: 751, max: 900 },
            { level: 4, min: 901, max: 1050 },
            { level: 5, min: 1051, max: 1200 },
            { level: 6, min: 1201, max: 1350 },
            { level: 7, min: 1351, max: 1530 },
            { level: 8, min: 1531, max: 1750 },
            { level: 9, min: 1751, max: 2000 },
            { level: 10, min: 2001, max: Infinity }
        ];

        const section = document.createElement('div');
        section.className = 'progress-section';

        const safePlayerLevel = typeof playerLevel === 'number' && playerLevel >= 1 && playerLevel <= 10 ? playerLevel : 0;
        const VIRTUAL_ELO_FOR_LVL_10 = 250;
        const barStartElo = eloRanges[0].min;
        const barEndElo = eloRanges[9].min + VIRTUAL_ELO_FOR_LVL_10;
        const totalBarSpan = barEndElo - barStartElo;

        // Calculate arrow position based on level progression (nodes are evenly spaced)
        let playerProgressPercentage = 0;
        if (playerElo !== null && !isNaN(playerElo) && safePlayerLevel > 0) {
            // Each level occupies 1/9 of the visual space (10 nodes = 9 segments)
            const segmentWidth = 100 / 9;

            if (safePlayerLevel === 10) {
                // Max level - position at the end
                playerProgressPercentage = 100;
            } else {
                // Find progress within current level
                const currentLevelRange = eloRanges.find(r => r.level === safePlayerLevel);
                const nextLevelMin = safePlayerLevel < 10 ? eloRanges.find(r => r.level === safePlayerLevel + 1).min : barEndElo;
                const levelSpan = nextLevelMin - currentLevelRange.min;
                const progressInLevel = (playerElo - currentLevelRange.min) / levelSpan;

                // Position based on level index (0-indexed) plus progress in current level
                const levelIndex = safePlayerLevel - 1;
                playerProgressPercentage = (levelIndex + progressInLevel) * segmentWidth;
                playerProgressPercentage = Math.max(0, Math.min(100, playerProgressPercentage));
            }
        }

        let eloToNextText = getTranslation('maxLevel');
        if (safePlayerLevel === 0 || playerElo === null || isNaN(playerElo)) {
            eloToNextText = getTranslation('unranked');
        } else if (safePlayerLevel < 10) {
            const nextLevel = safePlayerLevel + 1;
            const eloNeeded = eloRanges.find((r) => r.level === nextLevel).min;
            const eloDiff = eloNeeded - playerElo;
            eloToNextText = eloDiff > 0 ?
                getTranslation('eloToNext', { eloDiff, nextLevel }) :
                getTranslation('youAreLevel', { playerLevel });
        }

        // Create stepper structure
        section.innerHTML = `
            <div class="progress-info">
                <span class="elo-to-next">${eloToNextText}</span>
            </div>
            <div class="level-stepper">
                <div class="stepper-line-container">
                    <div class="stepper-line-background"></div>
                    <div class="stepper-line-progress"></div>
                    <div class="stepper-line-hover"></div>
                </div>
                <div class="stepper-nodes"></div>
            </div>
        `;

        // Initialize hover line
        const hoverLine = section.querySelector('.stepper-line-hover');
        if (hoverLine) {
            hoverLine.style.left = `${playerProgressPercentage}%`;
        }

        // Create level nodes
        const nodesContainer = section.querySelector('.stepper-nodes');
        eloRanges.forEach((range, index) => {
            const node = document.createElement('div');
            const isCompleted = range.level < safePlayerLevel;
            const isCurrent = range.level === safePlayerLevel;

            // For levels above player's level, show ELO needed tooltip
            let tooltipHTML = '';
            if (playerElo !== null && !isNaN(playerElo) && range.level > safePlayerLevel) {
                const eloNeeded = range.min - playerElo;
                const winsNeeded = Math.ceil(eloNeeded / 25);
                tooltipHTML = `
                    <div class="level-tooltip">
                        ${eloNeeded} ELO to Level ${range.level} (~${winsNeeded} Wins)
                    </div>
                `;
            }

            node.className = `stepper-node ${isCurrent ? 'current' : ''}`;
            node.innerHTML = `
                <div class="node-circle">
                    <img src="static/level${range.level}.svg" alt="Level ${range.level}">
                    <svg class="node-check-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                    ${isCurrent ? '<svg class="node-border-circle" viewBox="0 0 28 28"><circle cx="14" cy="14" r="13"/></svg>' : ''}
                </div>
                <div class="node-label">Lvl ${range.level}</div>
                ${tooltipHTML}
            `;

            // Hover Animation Logic
            node.addEventListener('mouseenter', () => {
                if (!hoverLine) return;

                // Calculate target position (center of node)
                // 10 nodes = 9 segments. Index 0 = 0%, Index 9 = 100%
                const segmentWidth = 100 / 9;
                const targetPercentage = index * segmentWidth;

                // Only animate if target is ahead of current progress
                if (targetPercentage > playerProgressPercentage) {
                    const widthNeeded = targetPercentage - playerProgressPercentage;
                    hoverLine.style.width = `${widthNeeded}%`;
                    hoverLine.style.opacity = '1';
                }
            });

            node.addEventListener('mouseleave', () => {
                if (!hoverLine) return;
                hoverLine.style.width = '0%';
                hoverLine.style.opacity = '0';
            });

            nodesContainer.appendChild(node);

            // Note: We no longer create individual "line-segment" divs between nodes. 
            // We use the continuous .stepper-line-progress bar instead.
        });

        const nodeElements = Array.from(section.querySelectorAll('.stepper-node'));
        const nodePositions = nodeElements.map((_, i) => (i / 9) * 100);

        function monitorProgressSync() {
            const progressLine = section.querySelector('.stepper-line-progress');
            const container = section.querySelector('.stepper-line-container');
            if (!progressLine || !container) return;

            const currentWidthPx = parseFloat(window.getComputedStyle(progressLine).width);
            const containerWidthPx = parseFloat(window.getComputedStyle(container).width);
            const currentPercentage = (currentWidthPx / containerWidthPx) * 100;

            let allSynced = true;

            nodeElements.forEach((node, i) => {
                const nodePos = nodePositions[i];
                const isCompleted = eloRanges[i].level < safePlayerLevel;
                const isCurrent = eloRanges[i].level === safePlayerLevel;

                if (isCompleted && !node.classList.contains('completed')) {
                    // Check if line has reached the node's visual bound
                    const threshold = nodePos - 1.5; // Slightly before center to account for icon width
                    if (i === 0 || currentPercentage >= threshold) {
                        node.classList.add('completed');
                    } else {
                        allSynced = false;
                    }
                }

                if (isCurrent && !node.classList.contains('animated')) {
                    const threshold = nodePos - 1.5;
                    if (currentPercentage >= threshold) {
                        node.classList.add('animated');
                    } else {
                        allSynced = false;
                    }
                }
            });

            if (!allSynced || currentPercentage < playerProgressPercentage - 0.1) {
                requestAnimationFrame(monitorProgressSync);
            }
        }

        // Trigger animation
        setTimeout(() => {
            section.classList.add('is-visible');
            const progressLine = section.querySelector('.stepper-line-progress');
            if (progressLine) {
                progressLine.style.width = `${playerProgressPercentage}%`;
                setTimeout(monitorProgressSync, 50); // Start monitoring immediately once animation starts
            }
        }, 100);

        return section;
    }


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
                    const color = eloChange >= 0 ? '#48bb78' : '#ff4b4b'; // Bright red/green from image
                    eloChangeHTML = ` <span style="font-weight: 700; color: ${color};">(${sign}${eloChange})</span>`;
                }

                const tr = document.createElement('tr');
                const td = document.createElement('td');
                td.className = 'tooltip-body';

                const eloText = `<span style="color: #ffffff; font-weight: 700; font-size: 0.9rem;">ELO: ${currentElo}${eloChangeHTML}</span>`;
                const levelText = `<span style="color: #94a3b8; font-size: 0.8rem; font-weight: 500;">Level ${level}</span>`;

                td.innerHTML = `<div class="premium-tooltip-content">${eloText}<br>${levelText}</div>`;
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
        const { y: yScale } = chart.scales;
        const eloData = chart.data.datasets[0].data;
        const maxElo = Math.max(...eloData);
        const maxY = yScale.getPixelForValue(maxElo);

        tooltipEl.style.opacity = 1;
        tooltipEl.style.left = positionX + tooltip.caretX + 'px';
        tooltipEl.style.top = (positionY + tooltip.caretY) + 'px';
        tooltipEl.style.transform = 'translate(-50%, -115%)';
    };

    const crosshairPlugin = {
        id: 'customCrosshair',
        beforeDatasetsDraw: (chart) => {
            if (chart.tooltip && chart.tooltip._active && chart.tooltip._active.length) {
                const ctx = chart.ctx;
                const activePoint = chart.tooltip._active[0];
                const x = activePoint.element.x;
                const y = activePoint.element.y;
                const bottomY = chart.scales.y.bottom;
                
                ctx.save();
                ctx.setLineDash([4, 4]);
                ctx.lineWidth = 2;
                ctx.strokeStyle = 'rgba(148, 163, 184, 0.5)'; // Muted blue-grey from image

                // Vertical Line (Only from point down, matching image)
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x, bottomY);
                ctx.stroke();

                ctx.restore();
            }
        }
    };

    const horizontalLevelLinesPlugin = {
        id: 'horizontalLevelLines',
        afterDraw: (chart) => {
            const { ctx, chartArea: { left, right }, scales: { y } } = chart;
            const eloData = chart.data.datasets[0].data;

            if (!eloData || eloData.length === 0) return;

            const lastElo = eloData[eloData.length - 1];
            const currentLevel = getLevelFromElo(lastElo);

            const style = getComputedStyle(document.documentElement);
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
                    ctx.strokeStyle = neutralColor;
                    ctx.setLineDash([4, 4]);
                    ctx.stroke();

                    ctx.fillStyle = neutralColor;
                    ctx.font = '600 10px Poppins';
                    ctx.textAlign = 'right';
                    ctx.fillText(getTranslation('levelLabel', { level: level }), right - 5, yPos - 5);
                }
            });

            ctx.restore();
        }
    };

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

                        const startMeta = chart.getDatasetMeta(0).data[startIndex];
                        const endMeta = chart.getDatasetMeta(0).data[endIndex];
                        const chartArea = chart.chartArea;
                        const { offsetLeft: positionX, offsetTop: positionY } = chart.canvas;

                        selectionTooltip.innerHTML = `Elo Change: <span style="color: ${color};">${sign}${diff}</span>`;
                        selectionTooltip.style.opacity = 1;

                        // Centered horizontally between points
                        selectionTooltip.style.left = (positionX + (startMeta.x + endMeta.x) / 2) + 'px';
                        // Highest point (top of chart)
                        selectionTooltip.style.top = (positionY + chartArea.top) + 'px';
                        selectionTooltip.style.transform = 'translate(-50%, -120%)';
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
        if (!fullHistory || fullHistory.length < 2) return;

        const historySlice = fullHistory.slice(0, numGames);

        const canvas = document.getElementById('elo-chart-canvas');
        if (!canvas) return;

        const existingChart = Chart.getChart(canvas);
        if (existingChart) {
            existingChart.destroy();
        }

        const reversedHistory = [...historySlice].reverse();
        const validHistory = reversedHistory.filter(match => match.elo != null);

        if (validHistory.length < 2) {
            const container = canvas.parentElement;
            if (container) {
                // Check if message already exists to avoid duplication
                let msg = container.querySelector('.no-data-msg');
                if (!msg) {
                    msg = document.createElement('div');
                    msg.className = 'no-data-msg';
                    msg.style.textAlign = 'center';
                    msg.style.padding = '2rem';
                    msg.style.color = 'var(--text-color-subtle)';
                    msg.textContent = getTranslation('notEnoughData') || "Not enough history to display graph";
                    container.appendChild(msg);
                }
                canvas.style.display = 'none';
            }
            return;
        }

        // Reset canvas display in case it was hidden
        canvas.style.display = 'block';
        const msg = canvas.parentElement?.querySelector('.no-data-msg');
        if (msg) msg.remove();

        const labels = validHistory.map(match => match.date);
        const eloData = validHistory.map(match => match.elo);

        const modernGraphMount = window.FaceitModules?.mountEloHistoryGraph;
        if (typeof modernGraphMount === 'function') {
            // Update the title before handing off to the module
            const titleEl = document.getElementById('elo-chart-title');
            if (titleEl) {
                const eloDifference = validHistory[validHistory.length - 1].elo - validHistory[0].elo;
                const sign = eloDifference >= 0 ? '+' : '';
                titleEl.innerHTML = `PROGRESSION GRAPH <span class="elo-difference-display">(${sign}${eloDifference})</span>`;
            }
            // Pass full data including eloChange and level for the rich tooltip
            const points = validHistory.map(match => ({
                label: match.date,
                elo: match.elo,
                eloChange: match.eloChange,
                level: getLevelFromElo(match.elo)
            }));
            eloChartInstance = modernGraphMount(canvas, points);
            return;
        }

        const style = getComputedStyle(document.documentElement);
        const textColorMuted = style.getPropertyValue('--text-color-muted').trim();
        const borderColor = style.getPropertyValue('--border-color').trim();

        const titleEl = document.getElementById('elo-chart-title');
        if (titleEl) {
            const eloDifference = validHistory[validHistory.length - 1].elo - validHistory[0].elo;
            const sign = eloDifference >= 0 ? '+' : '';
            titleEl.innerHTML = `PROGRESSION GRAPH <span class="elo-difference-display">(${sign}${eloDifference})</span>`;
        }

        const ctx = canvas.getContext('2d');
        const gradient = ctx.createLinearGradient(0, 0, 0, 250);
        gradient.addColorStop(0, `rgba(255, 255, 255, 0.25)`);
        gradient.addColorStop(1, `rgba(255, 255, 255, 0)`);

        const isLightMode = document.documentElement.classList.contains('light-mode');
        const graphLineColor = isLightMode ? '#000000' : '#ffffff';

        if (eloChartInstance) {
            eloChartInstance.destroy();
        }

        eloChartInstance = new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [{
                    label: 'Elo',
                    data: eloData,
                    borderColor: '#94a3b8',
                    backgroundColor: gradient,
                    fill: true,
                    borderWidth: 2,
                    pointRadius: 0,
                    pointHoverRadius: 6,
                    pointHoverBackgroundColor: '#94a3b8',
                    pointHoverBorderColor: '#ffffff',
                    pointHoverBorderWidth: 2,
                    tension: 0.4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: {
                    mode: 'index',
                    intersect: false,
                },
                layout: {
                    padding: {
                        left: 0,
                        right: 15,
                        top: 10,
                        bottom: 0
                    }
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
                animation: false,
                responsiveAnimationDuration: 0,
                transitions: {
                    active: { animation: { duration: 0 } }
                },
                scales: {
                    y: {
                        title: {
                            display: false, // Hidden to maximize graph space
                        },
                        grid: { display: false, drawBorder: false },
                        ticks: { color: '#94a3b8', font: { weight: '700', size: 11 }, stepSize: 100, padding: 10 },
                        afterDataLimits: (scale) => {
                            scale.max = scale.max * 1.05;
                            scale.min = scale.min * 0.95;
                        }
                    },
                    x: {
                        title: {
                            display: false,
                            text: 'Date',
                            color: '#ffffff',
                            font: { size: 12, weight: '600', family: 'Poppins' },
                            padding: { top: 10 }
                        },
                        grid: { display: false },
                        ticks: {
                            display: true,
                            color: '#94a3b8',
                            font: { weight: '700', size: 11 },
                            autoSkip: true,
                            maxRotation: 0,
                            minRotation: 0,
                            maxTicksLimit: window.innerWidth <= 600 ? 3 : 6,
                            callback: function (value, index, ticks) {
                                if (index === 0) return ''; // Hide the first date label
                                const labelVal = this.getLabelForValue(value);
                                let date = new Date(labelVal);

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
            plugins: [crosshairPlugin, horizontalLevelLinesPlugin, dragSelectPlugin]
        });
    }

    // --- NEW: Helper to convert skin name to filename ---
    // --- NEW: Helper to convert skin name to filename ---
    // --- NEW: Helper to convert skin name to filename ---
    // --- NEW: Helper to convert skin name to filename ---
    function getLoadoutImage(name, type) {
        const isKnife = type === 'knife';
        const folder = isKnife ? 'knives' : 'gloves';
        const defaultImg = isKnife ? 'knife_default.png' : 'gloves_default.png';

        if (!name || name === "Default Knife" || name === "Default Gloves") {
            return `${folder}/${defaultImg}`;
        }

        try {
            // 1. Remove Star (★) and StatTrak™ (handle different encodings)
            let clean = name.replace(/★/g, '').replace(/StatTrak™/g, '').replace(/StatTrak/g, '').trim();

            // 2. Remove Wear (e.g. (Field-Tested)) - split by '(' and take first part
            clean = clean.split('(')[0].trim();

            // 3. Handle Subfolders for BOTH Knives and Gloves
            let subFolder = '';
            let hasSkin = clean.includes('|');

            if (hasSkin) {
                const parts = clean.split('|');
                let itemType = parts[0].trim().toLowerCase();
                // Replace spaces with underscores
                itemType = itemType.replace(/\s+/g, '_');

                // FIX: Handle "Sport Gloves" (API) -> "sports_gloves" (Folder)
                if (itemType === 'sport_gloves') {
                    itemType = 'sports_gloves';
                }

                subFolder = `${itemType}/`;
            } else {
                // No skin specified (vanilla knife/glove) - need to create subfolder from the item name
                let itemType = clean.toLowerCase().replace(/\s+/g, '_');

                // FIX: Handle "Sport Gloves" (API) -> "sports_gloves" (Folder)
                if (itemType === 'sport_gloves') {
                    itemType = 'sports_gloves';
                }

                subFolder = `${itemType}/`;
            }

            // 4. Clean the full name for the filename
            clean = clean.replace(/\|/g, '');
            clean = clean.toLowerCase();
            clean = clean.trim().replace(/\s+/g, '_');


            // FIX: Ensure filename matches folder naming for Sport Gloves
            if (clean.startsWith('sport_gloves')) {
                clean = clean.replace('sport_gloves', 'sports_gloves');
            }

            // FIX: Handle vanilla knives/gloves (no skin specified, just the type)
            // If there's no skin (no pipe), append _vanilla
            if (!hasSkin) {
                clean = `${clean}_vanilla`;
            }

            return `${folder}/${subFolder}${clean}.png`;
        } catch (e) {
            console.error("Error parsing skin name:", name, e);
            return `${folder}/${defaultImg}`;
        }
    }

    function renderNewStats(profileData, statsData, mapData, historyData, mapEloChanges, loadoutData) {
        const container = document.createElement('div');
        container.className = 'stats-grid-container';
        const matches = safeStat(statsData.Matches, 0);
        const wins = safeStat(statsData.Wins, 0);
        const resultKeyMap = { 'Win': 'W', 'Loss': 'L', 'Draw': 'D', 'Unknown': '?' };

        // 1. Get raw names from API (defaults if null)
        let rawKnife = loadoutData ? sanitizeHTML(loadoutData.knife) : "Default Knife";
        let rawGloves = loadoutData ? sanitizeHTML(loadoutData.gloves) : "Default Gloves";

        // 2. Strip the wear for the tooltip (split by '(' and take the first part)
        const knifeName = rawKnife.split('(')[0].trim();
        const glovesName = rawGloves.split('(')[0].trim();

        // 3. Add "Vanilla" to tooltip if there's no skin specified (no pipe separator)
        const knifeTooltip = knifeName.includes('|') ? rawKnife : (rawKnife === "Default Knife" ? rawKnife : `${knifeName} Vanilla`);
        const glovesTooltip = glovesName.includes('|') ? rawGloves : (rawGloves === "Default Gloves" ? rawGloves : `${glovesName} Vanilla`);

        // Generate Image URLs using the helper
        const knifeImgSrc = `static/${getLoadoutImage(loadoutData ? loadoutData.knife : null, 'knife')}`;
        const glovesImgSrc = `static/${getLoadoutImage(loadoutData ? loadoutData.gloves : null, 'glove')}`;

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

        // --- Account Information ---
        const isPrivate = !profileData.steam_time_created && !profileData.steam_playtime_hours;

        let accountColumnHTML = '';
        if (isPrivate) {
            accountColumnHTML = `
                <div class="stats-card stats-card-centered account-card" style="position: relative;">
                    <h3 class="stats-card-title">${getTranslation('accountTitle')}</h3>
                    <div class="private-account-fallback">${getTranslation('privateAccount')}</div>
                </div>
            `;
        } else {
            const memberSinceDate = profileData.steam_time_created
                ? new Date(profileData.steam_time_created * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                : 'N/A';

            const rawHours = profileData.steam_playtime_hours;
            const hours = (rawHours !== null && rawHours > 0) ? `${formatNumber(rawHours)}h` : 'Private';

            accountColumnHTML = `
                <div class="account-column">
                    <div class="stats-card account-sub-card">
                        <h3 class="stats-card-title">${getTranslation('accountCreated')}</h3>
                        <div class="stats-card-centered-content">
                            <p class="stat-main">${memberSinceDate}</p>
                        </div>
                    </div>
                    <div class="stats-card account-sub-card">
                        <h3 class="stats-card-title">${getTranslation('accountCS2Hours')}</h3>
                        <div class="stats-card-centered-content">
                            <p class="stat-main">${hours}</p>
                        </div>
                    </div>
                    <div class="stats-card account-sub-card">
                        <h3 class="stats-card-title">${getTranslation('accountTotalMatches')}</h3>
                        <div class="stats-card-centered-content">
                            <p class="stat-main">${formatNumber(matches)}</p>
                        </div>
                    </div>
                </div>
            `;
        }

        // --- Leetify Stats ---
        // Benchmarks: realistic Leetify averages per Faceit level (community-derived)
        // reaction_time = Time to Damage (ms, lower is better)
        // preaim = Crosshair Placement angle (degrees, lower is better)
        // spray = Spray Accuracy (%, higher is better)
        // ct_opening / t_opening = Opening Duel Win Rate (%, higher is better)
        // trade = Trade Kill Success Rate (%, higher is better)
        const levelBenchmarks = {
            1: { reaction_time: 687.3, preaim: 11.54, spray: 29.8, ct_opening: 35.7, t_opening: 34.5, trade: 39.3 },
            2: { reaction_time: 663.4, preaim: 11.16, spray: 32.4, ct_opening: 40.8, t_opening: 37.4, trade: 40.3 },
            3: { reaction_time: 657.6, preaim: 10.27, spray: 34.5, ct_opening: 45.7, t_opening: 40.0, trade: 43.4 },
            4: { reaction_time: 644.8, preaim: 10.05, spray: 34.2, ct_opening: 45.7, t_opening: 40.7, trade: 43.5 },
            5: { reaction_time: 632.4, preaim: 10.26, spray: 34.2, ct_opening: 44.2, t_opening: 42.1, trade: 43.7 },
            6: { reaction_time: 630.2, preaim: 10.3, spray: 34.5, ct_opening: 47.8, t_opening: 42.9, trade: 43.8 },
            7: { reaction_time: 626.7, preaim: 10.02, spray: 34.9, ct_opening: 50.0, t_opening: 43.1, trade: 45.8 },
            8: { reaction_time: 620.9, preaim: 10.06, spray: 35.4, ct_opening: 49.6, t_opening: 44.6, trade: 45.8 },
            9: { reaction_time: 608.1, preaim: 9.74, spray: 36.2, ct_opening: 52.1, t_opening: 44.7, trade: 47.0 },
            10: { reaction_time: 520.4, preaim: 9.16, spray: 40.7, ct_opening: 55.7, t_opening: 43.6, trade: 49.6 }
        };

        const currentLevel = profileData.cs2_level || null;
        const benchmark = (currentLevel && levelBenchmarks[currentLevel]) ? levelBenchmarks[currentLevel] : levelBenchmarks[10];

        const leetifyStats = profileData.leetify_stats || {};

        function getComparisonHTML(value, benchmarkVal, type) {
            if (!value || isNaN(value)) return '';
            let isBetter = false;
            if (type === 'reaction' || type === 'preaim') {
                isBetter = value < benchmarkVal; // Lower is better
            } else {
                isBetter = value > benchmarkVal; // Higher is better
            }
            const arrow = isBetter ? '▲' : '▼';
            const colorClass = isBetter ? 'better' : 'worse';
            return `<div class="leetify-comparison ${colorClass}">
                        <span class="leetify-arrow">${arrow}</span>
                        <div class="leetify-comp-tooltip">Lvl ${currentLevel || 10} Avg: ${benchmarkVal}${type === 'reaction' ? 'ms' : (type === 'preaim' ? '°' : '%')}</div>
                    </div>`;
        }

        const rtVal = leetifyStats.reaction_time_ms;
        const paVal = leetifyStats.preaim;
        const saVal = leetifyStats.spray_accuracy;
        const coVal = leetifyStats.ct_opening_duel_win;
        const toVal = leetifyStats.t_opening_duel_win;
        const tkVal = leetifyStats.trade_kill_success;

        const reactionTime = rtVal ? Math.round(rtVal) : 'N/A';
        const preaim = paVal ? paVal.toFixed(1) + '°' : 'N/A';
        const sprayAccuracy = saVal ? saVal.toFixed(1) + '%' : 'N/A';
        const ctOpeningDuel = coVal ? coVal.toFixed(1) + '%' : 'N/A';
        const tOpeningDuel = toVal ? toVal.toFixed(1) + '%' : 'N/A';
        const tradeKill = tkVal ? tkVal.toFixed(1) + '%' : 'N/A';

        // Hide both Leetify cards entirely if all stats are N/A
        const allLeetifyNA = !rtVal && !paVal && !saVal && !coVal && !toVal && !tkVal;

        const leetifyStatsHTML = allLeetifyNA ? '' : `
            <div class="leetify-stats-row">
                <div class="leetify-stats-card">
                    <h3 class="stats-card-title">Aim & Mechanics</h3>
                    <div class="leetify-stat-items">
                        <div class="leetify-stat-item">
                            <div class="leetify-value-wrapper">
                                <span class="leetify-stat-value">${reactionTime}${reactionTime !== 'N/A' ? 'ms' : ''}</span>
                                ${getComparisonHTML(rtVal, benchmark.reaction_time, 'reaction')}
                            </div>
                            <span class="leetify-stat-label">Reaction Time</span>
                        </div>
                        <div class="leetify-stat-item">
                            <div class="leetify-value-wrapper">
                                <span class="leetify-stat-value">${preaim}</span>
                                ${getComparisonHTML(paVal, benchmark.preaim, 'preaim')}
                            </div>
                            <span class="leetify-stat-label">Pre-aim Angle</span>
                        </div>
                        <div class="leetify-stat-item">
                            <div class="leetify-value-wrapper">
                                <span class="leetify-stat-value">${sprayAccuracy}</span>
                                ${getComparisonHTML(saVal, benchmark.spray, 'spray')}
                            </div>
                            <span class="leetify-stat-label">Spray</span>
                        </div>
                    </div>
                </div>
                <div class="leetify-stats-card">
                    <h3 class="stats-card-title">Aggression & Teamplay</h3>
                    <div class="leetify-stat-items">
                        <div class="leetify-stat-item">
                            <div class="leetify-value-wrapper">
                                <span class="leetify-stat-value">${ctOpeningDuel}</span>
                                ${getComparisonHTML(coVal, benchmark.ct_opening, 'opening')}
                            </div>
                            <span class="leetify-stat-label">CT Opening Duel</span>
                        </div>
                        <div class="leetify-stat-item">
                            <div class="leetify-value-wrapper">
                                <span class="leetify-stat-value">${tOpeningDuel}</span>
                                ${getComparisonHTML(toVal, benchmark.t_opening, 'opening')}
                            </div>
                            <span class="leetify-stat-label">T Opening Duel</span>
                        </div>
                        <div class="leetify-stat-item">
                            <div class="leetify-value-wrapper">
                                <span class="leetify-stat-value">${tradeKill}</span>
                                ${getComparisonHTML(tkVal, benchmark.trade, 'trade')}
                            </div>
                            <span class="leetify-stat-label">Trade Kill</span>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const topSection = document.createElement('div');
        topSection.className = 'stats-grid-container stats-grid-top';
        topSection.innerHTML = leetifyStatsHTML;

        const bottomSection = document.createElement('div');
        bottomSection.className = 'stats-grid-container stats-grid-bottom';
        bottomSection.innerHTML = `<div class="stats-row">
            <div class="stats-card overall-stats-card">
                <h3 class="stats-card-title">Loadout</h3>
                
                <!-- UPDATED LOADOUT SECTION -->
                <div class="summary-stats-container">
                    
                    <!-- Knife Image with Custom Tooltip -->
                    <div class="loadout-item-wrapper">
                        <img src="${knifeImgSrc}" alt="${knifeName}" 
                             class="loadout-item-img"
                             onerror="this.src='static/knives/knife_default.png'">
                        <div class="loadout-custom-tooltip knife-tooltip">
                            <div class="loadout-tooltip-name">${knifeTooltip}</div>
                        </div>
                    </div>
                    
                    <!-- Plus Sign -->
                    <span class="loadout-plus">+</span>
                    
                    <!-- Gloves Image with Custom Tooltip -->
                    <div class="loadout-item-wrapper">
                        <img src="${glovesImgSrc}" alt="${glovesName}" 
                             class="loadout-item-img"
                             onerror="this.src='static/gloves/gloves_default.png'">
                        <div class="loadout-custom-tooltip glove-tooltip">
                            <div class="loadout-tooltip-name">${glovesTooltip}</div>
                        </div>
                    </div>
                         
                </div>
            </div>

            <div class="stats-card map-stats-card">
                <h3 class="stats-card-title">${getTranslation('mostPlayedMaps')}</h3>
                <div class="map-stats-list">${mapStatsHTML}</div>
            </div>

            ${accountColumnHTML}
        </div>`;

        return { topSection, bottomSection };
    }

    function formatRelativeDate(timestamp) {
        const now = new Date();
        const matchDate = new Date(timestamp);
        const diffDays = Math.floor((now - matchDate) / (1000 * 60 * 60 * 24));
        if (diffDays === 0) return getTranslation('today');
        if (diffDays === 1) return getTranslation('yesterday');
        return getTranslation('daysAgo', { diffDays });
    }

    function renderMatches(matchesWithDetails, listContainer) {
        const newRows = [];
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
            if ((match.eloChange !== null && match.eloChange !== undefined) || (match.result === 'Win' || match.result === 'Loss')) {
                let sign = '';
                let valueText = 'N/A';
                let colorClass = '';

                if (match.eloChange !== null && match.eloChange !== undefined) {
                    sign = match.eloChange > 0 ? '+' : '';
                    valueText = `${sign}${match.eloChange}`;
                    colorClass = match.eloChange > 0 ? 'win-color' : (match.eloChange < 0 ? 'loss-color' : '');
                } else {
                    // Fallback for missing ELO change but known result
                    colorClass = match.result === 'Win' ? 'win-color' : 'loss-color';
                }

                eloChangeHTML = `<div class="perf-item elo-change-item"><span class="perf-title">ELO</span><span class="perf-value ${colorClass}">${valueText}</span></div>`;
            }

            matchRow.innerHTML = `<div class="match-content"><div class="match-header"><div class="match-result-group"><span class="match-result">${resultText}</span></div><div class="match-meta"><a href="https://www.faceit.com/en/cs2/room/${match.matchId}" class="matchroom-link" target="_blank" rel="noopener noreferrer" title="View on FACEIT" onclick="event.stopPropagation()"><img src="static/faceit.svg" class="matchroom-icon" alt="Faceit Icon"> ${getTranslation('matchroom')}</a><span class="match-date">${formatRelativeDate(match.date)}</span></div></div><div class="match-body"><div class="map-info"><img src="static/maps/${mapImageName}.png" alt="${mapDisplayName}" class="map-image" onerror="this.onerror=null;this.src='static/maps/unknown.png';"><span class="map-name-detail">${mapDisplayName}</span></div><div class="player-perf"><div class="perf-item"><span class="perf-title">${getTranslation('kad')}</span><span class="perf-value">${details.kills}-${details.assists}-${details.deaths}</span></div>${eloChangeHTML}</div></div></div><div class="scoreboard-container"></div>`;
            listContainer.appendChild(matchRow);
            matchRow.addEventListener('click', handleMatchClick);

            newRows.push(matchRow);
        });

        return newRows;
    }

    async function preloadMatchDetails(matchRows) {
        if (!matchRows || matchRows.length === 0) return;

        await new Promise(resolve => setTimeout(resolve, 500));

        console.log(`%cStarting sequential preload for ${matchRows.length} matches...`, 'color: #88aaff;');

        for (const row of matchRows) {

            if (!document.body.contains(row)) return;

            if (row.scoreboardData || row.isPreloading) continue;

            const matchId = row.dataset.matchId;
            if (!matchId) continue;

            try {
                row.isPreloading = true;

                const response = await fetch(`${API_BASE_URL}/matches/${matchId}/scoreboard`);

                if (!response.ok) {
                    delete row.isPreloading;
                    continue;
                }

                const data = await response.json();

                if (document.body.contains(row)) {
                    row.scoreboardData = data;
                }

                delete row.isPreloading;

            } catch (error) {
                delete row.isPreloading;
            }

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

        if (matchRow.scoreboardData) {
            renderScoreboard(matchRow.scoreboardData, scoreboardContainer, mainPlayerId);
            return;
        }

        scoreboardContainer.innerHTML = `<div class="spinner-wrapper"><div class="details-spinner"></div></div>`;
        try {
            const response = await fetch(`${API_BASE_URL}/matches/${matchRow.dataset.matchId}/scoreboard`);
            if (!response.ok) throw new Error(getTranslation('scoreboardFailed'));
            const data = await response.json();
            matchRow.scoreboardData = data;

            delete matchRow.isPreloading;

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

                if (rank && rank <= 1000) {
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
                    <td class="col-adr">${stat(player.adr ? parseFloat(player.adr).toFixed(1) : 'N/A', isTop.adr)}</td>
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
                                            <tr><th>${getTranslation('player')}</th><th>${getTranslation('kad')}</th><th>${getTranslation('plusMinus')}</th><th class="col-adr">${getTranslation('adr')}</th></tr>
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

    async function initializeMatchHistory(nickname, playerId, initialMatches, totalMatches) {
        const placeholder = document.getElementById('match-history-placeholder');
        if (!placeholder) return;

        if (!initialMatches || !Array.isArray(initialMatches) || initialMatches.length === 0) {
            placeholder.innerHTML = `<div class="match-history-section"><h2 class="match-history-title">${getTranslation('matchHistory')}</h2><p style="text-align:center;color:var(--text-color-muted);margin-top:1rem;">${getTranslation('noMatches')}</p></div>`;
            return;
        }

        const historySection = document.createElement('div');
        historySection.className = 'match-history-section';
        if (playerId) historySection.dataset.playerId = playerId;
        historySection.innerHTML = `<h2 class="match-history-title">${getTranslation('matchHistory')}</h2><div class="match-list"></div>`;

        const listContainer = historySection.querySelector('.match-list');

        // Render only the first 5 matches initially
        const matchesToRender = initialMatches.slice(0, 5);
        const initialRows = renderMatches(matchesToRender, listContainer);
        preloadMatchDetails(initialRows);

        let matchesShown = matchesToRender.length;

        // If we have more matches available (either in the initial batch or on server), show button
        if (totalMatches > matchesShown) {
            const showMoreBtn = document.createElement('button');
            showMoreBtn.className = 'show-more-btn';
            showMoreBtn.textContent = getTranslation('showMore');
            historySection.appendChild(showMoreBtn);

            showMoreBtn.addEventListener('click', async () => {
                showMoreBtn.disabled = true;
                showMoreBtn.innerHTML = `<span class="button-spinner"></span> ${getTranslation('loading')}`;

                try {
                    let nextBatch = [];

                    // First, consume the rest of the in-memory matches (up to 50)
                    if (matchesShown < initialMatches.length) {
                        // Take next 10
                        const nextChunk = initialMatches.slice(matchesShown, matchesShown + 10);
                        nextBatch = nextChunk;
                    } else {
                        // Fetch from API
                        const response = await fetch(`${API_BASE_URL}/player/details/${encodeURIComponent(nickname)}?offset=${matchesShown}`);
                        if (!response.ok) throw new Error('Failed to load more matches');

                        const jsonResponse = await response.json();
                        // Handle both array and {match_history: [...]} formats
                        nextBatch = Array.isArray(jsonResponse) ? jsonResponse : (jsonResponse.match_history || []);
                    }

                    if (nextBatch && nextBatch.length > 0) {
                        const newRows = renderMatches(nextBatch, listContainer);
                        matchesShown += nextBatch.length;
                        preloadMatchDetails(newRows);
                    } else {
                        showMoreBtn.remove();
                        return;
                    }

                    if (matchesShown >= totalMatches) {
                        showMoreBtn.remove();
                    } else {
                        showMoreBtn.disabled = false;
                        showMoreBtn.textContent = getTranslation('showMore');
                    }
                } catch (error) {
                    console.error("Error loading more matches:", error);
                    showMoreBtn.textContent = "Error loading matches";
                    setTimeout(() => {
                        showMoreBtn.disabled = false;
                        showMoreBtn.textContent = getTranslation('showMore');
                    }, 2000);
                }
            });
        }

        placeholder.innerHTML = '';
        placeholder.appendChild(historySection);
    }



    function displaySuggestions(suggestions) {
        let suggestionsHTML = suggestions.map(p => `
            <a href="#" class="suggestion-chip" data-nickname="${sanitizeHTML(p.nickname)}">
                <img src="static/level${p.level || 0}.svg" class="suggestion-level-icon" alt="Lvl ${p.level || 0}">
                <span>${sanitizeHTML(p.nickname)}</span>
            </a>
        `).join('');

        const wrapper = `
            <div class="suggestions-section">
                <p class="suggestions-label">${getTranslation('didYouMean')}</p>
                <div class="suggestions-list">${suggestionsHTML}</div>
            </div>
        `;

        // Append to error message for an integrated look
        errorMessageEl.insertAdjacentHTML('beforeend', wrapper);
        errorMessageEl.classList.add('visible');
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
        let accountIcon = container.querySelector('.account-check-icon');
        const oldTooltip = container.querySelector('.account-check-tooltip');

        if (oldTooltip) {
            oldTooltip.remove();
        }

        if (!accountCheckData) {
            if (accountIcon) accountIcon.style.display = 'none';
            return;
        }

        if (!accountIcon) {
            accountIcon = document.createElement('div');
            accountIcon.className = 'account-check-icon';
            container.appendChild(accountIcon);
        }

        const { score, level, reasons } = accountCheckData;

        accountIcon.className = `account-check-icon level-${level.toLowerCase()}`;
        accountIcon.style.display = 'block';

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

        container.appendChild(tooltip);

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
        const nicknameSpan = nameFlagGroup.querySelector('.player-nickname');
        if (nicknameSpan) nicknameSpan.textContent = sanitizeHTML(profile.nickname);

        const avatarWrapper = headerContainer.querySelector('.avatar-wrapper');
        if (avatarWrapper) {
            const oldBadge = avatarWrapper.querySelector('.avatar-premiere-badge');
            if (oldBadge) oldBadge.remove();

            const premiereBadgeHTML = getPremiereBadgeHTML(profile);
            if (premiereBadgeHTML) {
                const tempDiv = document.createElement('div');
                tempDiv.innerHTML = premiereBadgeHTML;
                while (tempDiv.firstChild) {
                    avatarWrapper.appendChild(tempDiv.firstChild);
                }
            }
        }

        const avatarLink = avatarWrapper?.querySelector('a');
        if (avatarLink) avatarLink.href = `https://steamcommunity.com/profiles/${profile.steam_id_64}`;
        nameFlagGroup.querySelector('.faceit-link')?.remove();

        // Update MM Ranks Ribbon (Pinned to progressSection area)
        const oldProgressRibbon = headerContainer.parentElement?.querySelector('.progress-section .mm-ranks-ribbon-container');
        if (oldProgressRibbon) oldProgressRibbon.remove();

        const profileRibbonHTML = getMMRanksRibbonHTML(profile);
        if (profileRibbonHTML) {
            const ribbon = document.createElement('div');
            ribbon.className = 'mm-ranks-ribbon-container';
            ribbon.innerHTML = profileRibbonHTML;

            const progressSection = headerContainer.parentElement?.querySelector('.progress-section');
            if (progressSection) progressSection.appendChild(ribbon);
        }

        // renderOrUpdateAccountCheck(accountCheckData, headerContainer); // Removed per request

        const statusMap = { ingame: 'steamStatusIngame', online: 'steamStatusOnline', offline: 'steamStatusOffline' };
        const statusClass = profile.steam_status?.status || 'offline';
        const statusKey = statusMap[statusClass] || 'steamStatusOffline';
        const statusText = getTranslation(statusKey);

        let statusIndicator = nameFlagGroup.querySelector('.steam-status-indicator');

        if (!statusIndicator) {
            statusIndicator = document.createElement('span');
            statusIndicator.className = 'steam-status-indicator';
            const nicknameSpan = nameFlagGroup.querySelector('.player-nickname');
            if (nicknameSpan) nicknameSpan.insertAdjacentElement('afterend', statusIndicator);
            else nameFlagGroup.appendChild(statusIndicator);
        }

        statusIndicator.innerHTML = `
            <span class="status-icon ${statusClass}">
               <span class="inner-dot"></span>
            <span class="status-text ${statusClass}">${statusText}</span>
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
                    <span class="rank-badge-text">#${rank}<span class="region-text">${regionText}</span></span>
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

        if (statItems[0]) {
            statItems[0].querySelector('.stat-title').innerHTML = `<img src="static/crosshair.png" class="stat-icon"> ${getTranslation('statKD')}`;
            const valueGroup = statItems[0].querySelector('.stat-value-group');
            valueGroup.innerHTML = `
                <div class="stat-value">${parseFloat(stats['K/D Ratio']).toFixed(2)}</div>
                ${createComparisonIndicatorHTML(parseFloat(stats['K/D Ratio']), levelBenchmarks.kd, 'K/D', playerLevel)}
            `;
        }
        if (statItems[1]) {
            statItems[1].querySelector('.stat-title').innerHTML = `<img src="static/headshot.png" class="stat-icon"> ${getTranslation('statHS')}`;
            const valueGroup = statItems[1].querySelector('.stat-value-group');
            valueGroup.innerHTML = `
                <div class="stat-value">${parseFloat(stats['Headshots %']).toFixed(0)}%</div>
                ${createComparisonIndicatorHTML(parseFloat(stats['Headshots %']), levelBenchmarks.hs, 'HS%', playerLevel, true)}
            `;
        }
        if (statItems[2]) {
            statItems[2].querySelector('.stat-title').innerHTML = `<img src="static/trophy2.png" class="stat-icon"> ${getTranslation('statWinRate')}`;
            statItems[2].querySelector('.stat-value-group').innerHTML = `<div class="stat-value">${parseFloat(stats['Win Rate %']).toFixed(0)}%</div>`;
        }

        // renderOrUpdateAccountCheck(accountCheckData, headerContainer.querySelector('.avatar-wrapper')); // Removed per request

        // Update pin icon state and event handler
        const pinIcon = headerContainer.querySelector('.pin-player-icon');
        if (pinIcon) {
            const pinnedPlayer = localStorage.getItem('pinnedPlayer');
            console.log('Updating pin state for:', profile.nickname, '| Pinned player:', pinnedPlayer);

            // Update visual state
            if (pinnedPlayer && pinnedPlayer.toLowerCase() === profile.nickname.toLowerCase()) {
                console.log('Setting pin as ACTIVE');
                pinIcon.classList.add('active');
            } else {
                console.log('Setting pin as INACTIVE');
                pinIcon.classList.remove('active');
            }

            // Remove old event listeners by cloning the node
            const newPinIcon = pinIcon.cloneNode(true);
            pinIcon.parentNode.replaceChild(newPinIcon, pinIcon);

            // Add new event listener with current profile
            newPinIcon.addEventListener('click', (e) => {
                e.stopPropagation();
                const currentPinned = localStorage.getItem('pinnedPlayer');

                console.log('Pin clicked for:', profile.nickname);
                console.log('Currently pinned:', currentPinned);

                if (currentPinned && currentPinned.toLowerCase() === profile.nickname.toLowerCase()) {
                    // Unpin
                    console.log('Unpinning:', profile.nickname);
                    localStorage.removeItem('pinnedPlayer');
                    newPinIcon.classList.remove('active');
                } else {
                    // Pin (this will replace any existing pin)
                    console.log('Pinning:', profile.nickname, '(replacing:', currentPinned, ')');
                    localStorage.setItem('pinnedPlayer', profile.nickname);
                    newPinIcon.classList.add('active');

                    // Animation effect
                    newPinIcon.classList.add('pin-animate');
                    setTimeout(() => newPinIcon.classList.remove('pin-animate'), 500);
                }

                // Verify the change
                console.log('After click, pinnedPlayer is now:', localStorage.getItem('pinnedPlayer'));
            });
        }
    }

    function getMMRanksRibbonHTML(profile) {
        if (!profile || !profile.leetify_stats || !profile.leetify_stats.map_ranks) return '';

        // Sort by rank level descending (highest rank first)
        const sortedMaps = Object.keys(profile.leetify_stats.map_ranks).sort((a, b) => {
            return profile.leetify_stats.map_ranks[b] - profile.leetify_stats.map_ranks[a];
        });

        const rankMap = {
            1: 'silver_1.svg', 2: 'silver_2.svg', 3: 'silver_3.svg', 4: 'silver_4.svg',
            5: 'silver_elite.svg', 6: 'silver_elite_master.svg',
            7: 'gold_nova_1.svg', 8: 'gold_nova_2.svg', 9: 'gold_nova_3.svg', 10: 'gold_nova_master.svg',
            11: 'master_gaurdian_1.svg', 12: 'master_gaurdian_2.svg', 13: 'master_gaurdian_elite.svg',
            14: 'dmg.svg', 15: 'legendary_eagle.svg', 16: 'legendary_eagle_master.svg',
            17: 'supreme.svg', 18: 'global_elite.svg', 0: 'none.svg'
        };

        const validRanks = sortedMaps.filter(map => profile.leetify_stats.map_ranks[map] > 0);
        if (validRanks.length === 0) return '';

        let ribbonHTML = `<h3 class="mm-ranks-title">MM RANKS</h3><div class="mm-ranks-list">`;
        validRanks.forEach(map => {
            const rankLevel = profile.leetify_stats.map_ranks[map];
            const rankIcon = rankMap[rankLevel] || 'unknown.svg';
            const sanitizedMap = sanitizeHTML(map.toLowerCase());
            ribbonHTML += `
                <div class="ribbon-tag" title="${map}">
                     <img src="static/ranks/${rankIcon}" class="leetify-rank-icon">
                    <img src="static/maps/icons/${sanitizedMap}_icon.webp" class="leetify-map-icon" onerror="this.onerror=null; this.src='static/maps/icons/unknown_icon.webp';">
                </div>
            `;
        });
        ribbonHTML += `</div>`;
        return ribbonHTML;
    }

    async function renderPlayerStats(data) {
        const { profile, stats, map_stats, match_history, map_elo_changes, account_check, loadout } = data;

        // Start polling for new matches
        // Start polling for new matches ONLY if we are still on the player search view
        if (match_history && match_history.length > 0 && document.body.classList.contains('player-search-active')) {
            startMatchPolling(profile.nickname, match_history[0].matchId);
        }

        const existingHeader = playerOutput.querySelector('.player-header-container');
        const isRefresh = !!existingHeader && !!existingHeader.querySelector('#player-avatar');
        let headerContainer;

        if (isRefresh) {
            headerContainer = existingHeader;
            updatePlayerHeaderDOM(headerContainer, profile, stats, account_check);
            playerOutput.querySelectorAll(':scope > *:not(.player-header-container)').forEach(el => el.remove());
        } else {
            // Remove skeleton screen before replacing with real content
            window.FaceitModules?.skeletons?.hide?.();
            playerOutput.innerHTML = '';
            // Ensure the DOM clearance is processed before we start adding new elements
            // to guarantee the entrance animations trigger cleanly.
            await new Promise(resolve => requestAnimationFrame(resolve));
            
            const saneNickname = sanitizeHTML(profile.nickname);
            headerInput.placeholder = saneNickname;

            headerContainer = document.createElement('div');
            headerContainer.className = 'player-header-container';

            const statusMap = { ingame: 'steamStatusIngame', online: 'steamStatusOnline', offline: 'steamStatusOffline' };
            const statusClass = profile.steam_status?.status || 'offline';
            const statusKey = statusMap[statusClass] || 'steamStatusOffline';
            const statusText = getTranslation(statusKey);

            const premiereBadgeHTML = getPremiereBadgeHTML(profile);

            const mainStatsWrapper = document.createElement('div');
            mainStatsWrapper.className = 'main-stats-wrapper';
            mainStatsWrapper.appendChild(createAvatarWithLevelIcon(profile.avatar, profile.cs2_level, profile.steam_id_64, premiereBadgeHTML));

            // --- PIN PLAYER FEATURE ---
            const pinIcon = document.createElement('div');
            pinIcon.className = 'pin-player-icon';
            pinIcon.title = 'Pin Player';

            // Check if current player is pinned
            const pinnedPlayer = localStorage.getItem('pinnedPlayer');
            if (pinnedPlayer && pinnedPlayer.toLowerCase() === profile.nickname.toLowerCase()) {
                pinIcon.classList.add('active');
            }

            // Use a simple SVG for the pin
            pinIcon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M16 12V4H17V2H7V4H8V12L6 14V16H11.2V22H12.8V16H18V14L16 12Z" fill="currentColor"/></svg>`;

            pinIcon.addEventListener('click', (e) => {
                e.stopPropagation();
                const currentPinned = localStorage.getItem('pinnedPlayer');

                console.log('Pin clicked for:', profile.nickname);
                console.log('Currently pinned:', currentPinned);

                if (currentPinned && currentPinned.toLowerCase() === profile.nickname.toLowerCase()) {
                    // Unpin
                    console.log('Unpinning:', profile.nickname);
                    localStorage.removeItem('pinnedPlayer');
                    pinIcon.classList.remove('active');
                } else {
                    // Pin (this will replace any existing pin)
                    console.log('Pinning:', profile.nickname, '(replacing:', currentPinned, ')');
                    localStorage.setItem('pinnedPlayer', profile.nickname);
                    pinIcon.classList.add('active');

                    // Animation effect
                    pinIcon.classList.add('pin-animate');
                    setTimeout(() => pinIcon.classList.remove('pin-animate'), 500);
                }

                // Verify the change
                console.log('After click, pinnedPlayer is now:', localStorage.getItem('pinnedPlayer'));
            });

            mainStatsWrapper.appendChild(pinIcon);
            // --------------------------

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
                    <span class="rank-badge-text">#${rank}<span class="region-text">${regionText}</span></span>
                    <svg class="rank-badge-icon" viewBox="0 0 24 24">
                        <path class="badge-icon-background" d="M12 24c6.627 0 12-5.373 12-12S18.627 0 12 0 0 5.373 0 12s5.373 12 12 12"></path>
                        <path class="badge-icon-wreath" d="${badgeWreathPath}"></path>
                    </svg>
                </div>`;
            } else if (rank) {
                globalRankDisplayHTML = `<span class="player-global-rank" title="Global Rank #${formatNumber(rank)}"><img src="static/globe.svg" alt="World Rank"> #${formatNumber(rank)}</span>`;
            }

            const playerLevel = profile.cs2_level || 1;
            const levelBenchmarks = BENCHMARKS[playerLevel] || BENCHMARKS[1];

            info.innerHTML = `
            <div class="name-elo-container">
                <div class="name-flag-group">
                    <img src="static/flags/${profile.country ? sanitizeHTML(profile.country.toLowerCase()) : 'un'}.png" alt="${sanitizeHTML(profile.country) || 'N/A'}" class="flag-img" onerror="this.src='static/flags/un.png';">
                    <span class="player-nickname">${saneNickname}</span>
                    
                    <span class="steam-status-indicator">
                        <span class="status-icon ${statusClass}">
                            <span class="inner-dot"></span>
                        </span>
                        <span class="status-text ${statusClass}">${statusText}</span>
                    </span>

                    ${rankBadgeHTML}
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



            // Refresh button moved to renderNewStats

            playerOutput.appendChild(headerContainer);
        }

        const progressBarSection = createLevelProgressBar(profile.cs2_elo, profile.cs2_level);

        // --- Matchmaking Ranks Ribbon ---
        const ribbonHTML = getMMRanksRibbonHTML(profile);
        if (ribbonHTML) {
            const ribbonContainer = document.createElement('div');
            ribbonContainer.className = 'mm-ranks-ribbon-container';
            ribbonContainer.innerHTML = ribbonHTML;
            progressBarSection.appendChild(ribbonContainer);
        }

        // Create and append refresh button to progress section
        const refreshBtn = document.createElement('button');
        refreshBtn.id = 'refresh-stats-btn';
        refreshBtn.className = 'refresh-btn-progress';
        refreshBtn.title = 'Refresh Stats';
        refreshBtn.innerHTML = `<img src="static/refresh.svg" alt="Refresh">`;

        refreshBtn.addEventListener('click', () => {
            if (currentNickname && !refreshBtn.disabled) {
                fetchStats(currentNickname);
            }
        });

        progressBarSection.appendChild(refreshBtn);
        playerOutput.appendChild(progressBarSection);

        const eloChartSection = document.createElement('div');
        eloChartSection.className = 'elo-chart-section';
        eloChartSection.innerHTML = `
            <div class="elo-chart-header">
                <h2 class="elo-chart-title" id="elo-chart-title"></h2>
            </div>
            <div class="elo-chart-controls" style="display: none;">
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
        const defaultGames = isMobile ? 25 : 50;
        renderEloChart(match_history, defaultGames);

        eloChartSection.querySelector('.elo-chart-controls').addEventListener('click', (e) => {
            if (e.target.matches('.chart-period-btn')) {
                const numGames = parseInt(e.target.dataset.games, 10);

                eloChartSection.querySelectorAll('.chart-period-btn').forEach(btn => btn.classList.remove('active'));
                e.target.classList.add('active');

                renderEloChart(match_history, numGames);
            }
        });

        // Defer parsing and rendering of the rest of the elements
        // This ensures the main card and chart appears instantly
        setTimeout(() => {
            requestAnimationFrame(() => {
                const { topSection, bottomSection } = renderNewStats(profile, stats, map_stats, match_history, map_elo_changes, loadout);

                // Insert Aim & Mechanics / Aggression & Teamplay BEFORE the elo chart
                playerOutput.insertBefore(topSection, eloChartSection);

                // Insert Loadout / Maps / Account AFTER the elo chart
                playerOutput.insertBefore(bottomSection, eloChartSection.nextSibling);

                const matchHistoryPlaceholder = document.createElement('div');
                matchHistoryPlaceholder.id = 'match-history-placeholder';
                playerOutput.appendChild(matchHistoryPlaceholder);
                initializeMatchHistory(profile.nickname, profile.player_id, match_history, stats.Matches);
            });
        }, 150);
    }

    async function fetchStats(nickname) {
        stopMatchPolling(); // Stop any existing polling
        if (isLoading) return;
        if (activePlayerFetchController) {
            activePlayerFetchController.abort();
        }
        activePlayerFetchController = new AbortController();
        isLoading = true;
        // Reset view time to prevent immediate notifications
        lastPlayerPageViewTime = 0;
        const startTime = performance.now();
        let t1_responded, t2_parsed, t3_images, t4_rendered;

        try {
            console.log(`% cfetchStats: Starting for "${nickname}"...`, 'color: #88aaff; font-weight: bold;');

            showErrorMessage('');

            const playerHeaderContainer = playerOutput.querySelector('.player-header-container');
            // Normalize caching check to be case-insensitive
            const isRefresh = !!playerHeaderContainer && currentNickname && (currentNickname.toLowerCase() === nickname.toLowerCase());

            // Moved clearing inputs to after successful fetch or in specific UI states
            // mainInput.value = '';
            // headerInput.value = '';

            const urlMatch = nickname.match(/^https?:\/\/(www\.)?faceit\.com\/[a-zA-Z-]+\/players\/([a-zA-Z0-9-_]+)/);
            // Match Steam profile URL with numeric ID: steamcommunity.com/profiles/76561198...
            const steamProfileMatch = nickname.match(/steamcommunity\.com\/profiles\/(\d+)/);
            // Match Steam vanity URL: steamcommunity.com/id/vanityname
            const steamVanityMatch = nickname.match(/steamcommunity\.com\/id\/([a-zA-Z0-9_-]+)/);

            let finalNickname;
            if (urlMatch && urlMatch[2]) {
                finalNickname = urlMatch[2];
            } else if (steamProfileMatch && steamProfileMatch[1]) {
                // Pass the raw Steam64 ID — backend already handles this
                finalNickname = steamProfileMatch[1];
            } else if (steamVanityMatch && steamVanityMatch[1]) {
                // Pass as a special identifier so backend knows to resolve vanity
                finalNickname = 'steam_vanity:' + steamVanityMatch[1];
            } else {
                finalNickname = nickname;
            }
            currentNickname = finalNickname;

            setupResultsView();
            showView('player-search-view');
            playerOutput.classList.remove('hidden');
            document.body.classList.remove('search-centered-mode');
            playerSearchView.classList.add('hidden');
            featuredPlayersContainer.classList.add('hidden');
            playerOutput.style.opacity = '1';
            playerOutput.style.pointerEvents = 'auto';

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
                showButtonSpinner();
                renderLoadingSkeletons();
            }

            try {
                const data = moduleApiClient
                    ? await moduleApiClient.fetchPlayerDetails(finalNickname, { signal: activePlayerFetchController.signal })
                    : await fetch(`${API_BASE_URL}/player/details/${encodeURIComponent(finalNickname)}`, { signal: activePlayerFetchController.signal }).then(async (response) => {
                        if (!response.ok) {
                            const err = new Error(`Request failed (${response.status})`);
                            err.status = response.status;
                            throw err;
                        }
                        return response.json();
                    });

                t1_responded = performance.now();
                const serverResponseTime = (t1_responded - startTime);

                if (!data) {
                    // View check: only handle errors if we are still on player-search-view
                    if (!document.body.classList.contains('player-search-active')) {
                        return;
                    }
                }

                // View check: only proceed with rendering if we are still on player-search-view
                if (!document.body.classList.contains('player-search-active')) {
                    return;
                }

                t2_parsed = performance.now();
                const jsonParseTime = (t2_parsed - t1_responded);

                lastPlayerData = data;

                // Store the current player in sessionStorage for tab navigation persistence
                sessionStorage.setItem('lastSearchedPlayer', finalNickname);

                const { profile, match_history, map_stats, stats, map_elo_changes, loadout } = data;
                const saneNickname = sanitizeHTML(profile.nickname);
                const titleText = `${saneNickname} CS2 Stats - Faceit Elo & K / D | FaceitStats.gg`;
                document.title = titleText;

                // Dynamic Meta Description Update
                let metaDesc = document.querySelector('meta[name="description"]');
                if (metaDesc) {
                    metaDesc.setAttribute('content', `Check ${saneNickname}'s CS2 Faceit stats. Elo: ${profile.cs2_elo}, Level: ${profile.cs2_level}, K/D: ${parseFloat(stats['K / D Ratio'] || 0).toFixed(2)}. View match history and ranking.`);
                }

                // Dynamic Schema.org Injection
                const schemaId = 'dynamic-player-schema';
                let script = document.getElementById(schemaId);
                if (!script) {
                    script = document.createElement('script');
                    script.id = schemaId;
                    script.type = 'application/ld+json';
                    document.head.appendChild(script);
                }

                const playerSchema = {
                    "@context": "https://schema.org",
                    "@type": "ProfilePage",
                    "mainEntity": {
                        "@type": "Person",
                        "name": saneNickname,
                        "interactionStatistic": [
                            {
                                "@type": "InteractionCounter",
                                "interactionType": "http://schema.org/WatchAction",
                                "userInteractionCount": parseInt(stats.Matches || 0)
                            }
                        ],
                        "agentInteractionStatistic": {
                            "@type": "InteractionCounter",
                            "interactionType": "http://schema.org/WriteAction",
                            "userInteractionCount": profile.cs2_elo || 0
                        },
                        "image": profile.avatar || "https://faceitstats.gg/static/user.jpg",
                        "description": `CS2 Player ${saneNickname} - Level ${profile.cs2_level} - Elo ${profile.cs2_elo}`
                    }
                };
                script.textContent = JSON.stringify(playerSchema);


                // Update URL without reloading
                const newUrl = new URL(window.location.href);
                newUrl.searchParams.set('player', saneNickname);
                window.history.pushState({ path: newUrl.toString() }, '', newUrl.toString());

                // Preload images in background without blocking render to avoid potential 10s hangs
                awaitImages([
                    profile.avatar,
                    `static/level${profile.cs2_level || 0}.svg`,
                    `static/flags/${profile.country ? profile.country.toLowerCase() : 'un'}.png`,
                    ...match_history.slice(0, 3).flatMap(match => match.details?.mapName ? [`static/maps/${match.details.mapName.replace('de_', '').toLowerCase()}.png`, `static/maps/icons/${match.details.mapName.replace('de_', '').toLowerCase()}_icon.webp`] : []),
                    ...map_stats.slice(0, 3).map(map => `static/maps/icons/${map.name.toLowerCase()}_icon.webp`)
                ]);

                t3_images = performance.now();
                const imagePreloadTime = (t3_images - t2_parsed);

                const overlaySpinner = document.getElementById('transition-spinner');
                if (overlaySpinner) overlaySpinner.remove();

                playerOutput.style.opacity = '1';
                playerOutput.style.pointerEvents = 'auto';

                // Clear inputs only after successful render
                mainInput.value = '';
                headerInput.value = '';

                lastPlayerPageViewTime = Date.now();
                await renderPlayerStats(data);

                t4_rendered = performance.now();
                const renderTime = (t4_rendered - t3_images);
                const totalDuration = (t4_rendered - startTime);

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
                    if (data.timings.BREAKDOWN) {
                        console.groupCollapsed("  ↳ Parallel Breakdown (Detailed)");
                        Object.entries(data.timings.BREAKDOWN)
                            .sort(([, a], [, b]) => b - a)
                            .forEach(([key, value]) => {
                                console.log(`      ${key.padEnd(12)}: ${value.toFixed(0)} ms`);
                            });
                        console.groupEnd();
                    }
                    console.log(`Account Check:    ${data.timings["3_AccountCheck"].toFixed(0)} ms`);
                    console.log(`Final Processing: ${data.timings["4_Processing"].toFixed(0)} ms`);
                    console.log(`---------------------------------`);
                    console.log(`%cTotal (Backend):  ${data.timings["TOTAL_BACKEND"].toFixed(0)} ms`, 'font-weight: bold;');
                    console.groupEnd();
                } else {
                    console.warn("No 'timings' object received from backend. Update your backend to see a detailed breakdown.");
                }

                console.groupEnd();

            } catch (error) {
                if (error.name === 'AbortError') {
                    return;
                }
                const overlaySpinner = document.getElementById('transition-spinner');
                if (overlaySpinner) overlaySpinner.remove();
                console.error("fetchStats error:", error);

                if (error.status === 404) {
                    try {
                        const suggestions = moduleApiClient
                            ? await moduleApiClient.fetchPlayerSuggestions(finalNickname)
                            : await fetch(`${API_BASE_URL}/suggest_players?nickname=${encodeURIComponent(finalNickname)}`).then((r) => r.json());
                        if (Array.isArray(suggestions) && suggestions.length > 0) {
                            displaySuggestions(suggestions);
                        } else {
                            showErrorMessage(getTranslation('errorPlayerNotFound'));
                        }
                    } catch (suggestError) {
                        showErrorMessage(getTranslation('errorPlayerNotFound'));
                    }
                    window.FaceitModules?.skeletons?.hide?.();
                    playerOutput.innerHTML = '';
                    playerOutput.classList.add('hidden');
                    playerSearchView.classList.remove('hidden');
                    featuredPlayersContainer.classList.remove('hidden');
                    document.title = originalTitle;
                    lastPlayerData = null;
                    return;
                }

                // Show error if not already handled
                if (!errorMessageEl.textContent) {
                    showErrorMessage(getTranslation('errorFailedToFetch'));
                }

                document.title = originalTitle;
                if (!isRefresh) {
                    document.body.classList.add('search-failure');
                    window.FaceitModules?.skeletons?.hide?.();
                    playerOutput.innerHTML = '';
                    playerOutput.classList.add('hidden');
                    playerSearchView.classList.remove('hidden');
                    featuredPlayersContainer.classList.remove('hidden');
                } else {
                    playerOutput.querySelector('.spinner-wrapper')?.remove();
                    playerOutput.insertAdjacentHTML('beforeend', `<p style="text-align: center; color: var(--loss-color); padding: 2rem;">${getTranslation('errorRefreshFailed')}</p>`);
                }
            }
        } finally {
            isLoading = false;
            activePlayerFetchController = null;
            hideButtonSpinner();
            const finalRefreshBtn = document.getElementById('refresh-stats-btn');
            if (finalRefreshBtn) {
                finalRefreshBtn.classList.remove('is-loading');
                finalRefreshBtn.disabled = false;
            }
        }
    }

    function showButtonSpinner() {
        if (fetchBtn) { fetchBtn.disabled = true; fetchBtn.innerHTML = `<span class="button-spinner"></span>`; }
        if (headerFetchBtn) { headerFetchBtn.disabled = true; headerFetchBtn.innerHTML = `<span class="button-spinner"></span>`; }
    }

    const SEARCH_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2" stroke="currentColor" style="width: 24px; height: 24px;"><path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" /></svg>`;

    function hideButtonSpinner() {
        if (fetchBtn) { fetchBtn.disabled = false; fetchBtn.innerHTML = SEARCH_ICON_SVG; }
        if (headerFetchBtn) { headerFetchBtn.disabled = false; headerFetchBtn.innerHTML = SEARCH_ICON_SVG; }
    }

    function displayRandomTeam() {
        const randomTeam = TEAMS[Math.floor(Math.random() * TEAMS.length)];
        const textElement = featuredPlayersContainer.querySelector('p');
        const listElement = featuredPlayersContainer.querySelector('ul');
        if (!textElement || !listElement) return;
        textElement.textContent = getTranslation('featuredPlayersFromTeam', { teamName: sanitizeHTML(randomTeam.name) });
        textElement.removeAttribute('data-i18n');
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

    function handleApiStatusPosition() {
        const apiStatusContainer = document.getElementById('api-status-container');
        const themeToggle = document.querySelector('.theme-toggle');
        const footerElement = document.querySelector('footer');
        if (!footerElement) return;

        if (window.innerWidth <= 1100) {
            // Move API Status to Footer Right
            const footerRight = footerElement.querySelector('.footer-right');
            if (apiStatusContainer && footerRight && apiStatusContainer.parentElement !== footerRight) {
                footerRight.appendChild(apiStatusContainer);
            }

            // Move Theme Toggle to Footer Left
            const footerLeft = footerElement.querySelector('.footer-left');
            if (themeToggle && footerLeft && themeToggle.parentElement !== footerLeft) {
                // Insert at the beginning of footer-left to be "to the left" of the disclaimer
                footerLeft.insertBefore(themeToggle, footerLeft.firstChild);
            }
        } else {
            // Move both back to body for fixed positioning on Desktop
            if (apiStatusContainer && apiStatusContainer.parentElement !== document.body) {
                document.body.appendChild(apiStatusContainer);
            }
            if (themeToggle && themeToggle.parentElement !== document.body) {
                document.body.appendChild(themeToggle);
            }
        }
    }

    // Footer scroll-reveal + status icon dock behavior
    // Icons are fixed (don't move with scroll) until the footer's language row
    // reaches them, then they become absolute (scroll with content).
    function handleFooterVisibility() {
        const footer = document.querySelector('footer');
        if (!footer || window.innerWidth <= 1100) return;
        const scrollBottom = window.innerHeight + window.scrollY;
        const docHeight = document.documentElement.scrollHeight;
        const isAtBottom = docHeight - scrollBottom < 150;

        if (isAtBottom) {
            footer.classList.add('footer-visible');
        } else {
            footer.classList.remove('footer-visible');
        }

        const apiStatus = document.getElementById('api-status-container');
        const themeToggle = document.getElementById('header-theme-toggle');
        if (!apiStatus || !themeToggle) return;

        const langContainer = footer.querySelector('.language-selector-container');
        const footerLeft = footer.querySelector('.footer-left');
        if (!langContainer || !footerLeft) return;

        // Both are in the same flex row with center alignment, 
        // but we'll use the language container as the primary Y pivot.
        const langRect = langContainer.getBoundingClientRect();
        const langCenterY = langRect.top + langRect.height / 2;

        const fixedBottomPx = 24; // 1.5rem

        // Handle API Status (Right)
        const statusHeight = apiStatus.offsetHeight;
        const fixedStatusY = window.innerHeight - fixedBottomPx - statusHeight / 2;

        if (langCenterY <= fixedStatusY) {
            const langDocY = langRect.top + window.scrollY + langRect.height / 2;
            apiStatus.style.position = 'absolute';
            apiStatus.style.left = 'auto'; // Clear left
            apiStatus.style.right = '1.5rem';
            apiStatus.style.bottom = 'auto';
            apiStatus.style.top = (langDocY - statusHeight / 2) + 'px';
        } else {
            apiStatus.style.position = 'fixed';
            apiStatus.style.left = 'auto';
            apiStatus.style.right = '1.5rem';
            apiStatus.style.bottom = '1.5rem';
            apiStatus.style.top = 'auto';
        }

        // Handle Theme Toggle (Left)
        const themeHeight = themeToggle.offsetHeight;
        const fixedThemeY = window.innerHeight - fixedBottomPx - themeHeight / 2;
        const footerLeftRect = footerLeft.getBoundingClientRect();
        const footerLeftCenterY = footerLeftRect.top + footerLeftRect.height / 2;

        if (footerLeftCenterY <= fixedThemeY) {
            const footerLeftDocY = footerLeftRect.top + window.scrollY + footerLeftRect.height / 2;
            themeToggle.style.position = 'absolute';
            themeToggle.style.right = 'auto'; // Force clear right
            themeToggle.style.left = '1.5rem';
            themeToggle.style.bottom = 'auto';
            themeToggle.style.top = (footerLeftDocY - themeHeight / 2) + 'px';
            themeToggle.classList.add('is-snapped');
        } else {
            themeToggle.style.position = 'fixed';
            themeToggle.style.right = 'auto';
            themeToggle.style.left = '1.5rem';
            themeToggle.style.bottom = '1.5rem';
            themeToggle.style.top = 'auto';
            themeToggle.classList.remove('is-snapped');
        }
    }
    window.addEventListener('scroll', handleFooterVisibility, { passive: true });

    function setupEventListeners() {
        setupLanguageSelector();
        const initialLang = getInitialLanguage();
        setLanguage(initialLang);

        // Initialize status instantly from cache
        const cachedStatus = localStorage.getItem('api_status_data');
        if (cachedStatus) {
            lastApiStatusData = JSON.parse(cachedStatus);
            renderApiStatus(lastApiStatusData);
        }

        checkApiStatus();
        setInterval(checkApiStatus, 120000);

        updateResponsiveElements();
        window.addEventListener('resize', updateResponsiveElements);

        handleApiStatusPosition();

        tabsContainer.addEventListener('click', (e) => {
            if (e.target.matches('.tab-button')) {
                showView(e.target.dataset.view);
            }
        });

        // Logo / Home links reset
        document.querySelectorAll('.header-title-link').forEach(link => {
            link.addEventListener('click', () => {
                sessionStorage.removeItem('lastSearchedPlayer');
                // No need to clear currentNickname here as page reloads on normal click,
                // but if we had SPA routing we'd do more.
            });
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

        if (window.FaceitModules?.setupInstantSearch) {
            window.FaceitModules.setupInstantSearch(mainInput, fetchStats);
            window.FaceitModules.setupInstantSearch(headerInput, fetchStats);
        }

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

    displayRandomTeam();
    setupEventListeners();

    // --- New Game Notification Logic ---
    let lastKnownMatchId = null;
    let pollingNickname = null;

    function startMatchPolling(nickname, initialMatchId) {
        stopMatchPolling(); // Clear any existing
        pollingNickname = nickname;
        lastKnownMatchId = initialMatchId;

        // Poll every 10 seconds
        matchPollingInterval = setInterval(() => checkNewMatch(), 10000);
    }

    function stopMatchPolling() {
        if (matchPollingInterval) {
            clearInterval(matchPollingInterval);
            matchPollingInterval = null;
        }
        pollingNickname = null;
        lastKnownMatchId = null;
    }

    async function checkNewMatch() {
        if (document.hidden || !pollingNickname || !lastKnownMatchId) return;

        try {
            const response = await fetch(`${API_BASE_URL}/player/latest_match/${pollingNickname}`);
            if (!response.ok) return;
            const match = await response.json();

            // 1. Initial Check: Is it a new match ID?
            if (match && match.matchId && match.matchId !== lastKnownMatchId) {
                const mapName = match.details?.mapName || '';
                const eloChange = match.eloChange;

                // 2. Data Validation: Ensure we have actual results (Elo change or Map)
                // Filter out "Unknown Map" or missing Elo data which implies processing isn't done
                const isValidData = eloChange !== undefined && eloChange !== null && mapName !== 'Unknown Map' && mapName !== '';

                if (isValidData) {
                    // Valid new match found!
                    lastKnownMatchId = match.matchId;

                    // Trigger Auto-Refresh
                    console.log("[Polling] New valid match found. Refreshing data...");
                    if (pollingNickname) {
                        // Clear backend cache first to ensure we get fresh stats
                        // Add catch block to ensure fetchStats runs even if clear_cache fails
                        await fetch(`${API_BASE_URL}/player/clear_cache/${pollingNickname}`, { method: 'POST' })
                            .catch(err => console.error("Cache clear failed:", err));
                        fetchStats(pollingNickname);
                    }

                    // Show Notification
                    showMatchNotification(match);
                } else {
                    console.log("[Polling] New match ID detected but data incomplete (processing). Retrying next poll.");
                }
            }
        } catch (e) {
            console.warn("Polling error:", e);
        }
    }

    // Expose for testing
    window.simulateMatch = function (result = 'Win', mapName = 'Dust2', eloChange = 25) {
        showMatchNotification({
            result: result,
            eloChange: eloChange,
            details: {
                mapName: mapName,
                kills: 22,
                assists: 4,
                deaths: 15
            }
        });

        // Simulate refresh for testing
        if (pollingNickname) {
            console.log(`[Test] Simulating ${result} on ${mapName}. Refreshing ${pollingNickname}...`);
            fetch(`${API_BASE_URL}/player/clear_cache/${pollingNickname}`, { method: 'POST' })
                .then(() => fetchStats(pollingNickname))
                .catch(err => {
                    console.error("Test cache clear failed:", err);
                    fetchStats(pollingNickname);
                });
        }
    };

    window.testNotification = function (mapName = 'Dust2') {
        window.simulateMatch('Win', mapName, 25);
    };

    function showMatchNotification(match) {
        // 1. Only show if we are on a player page (results-shown AND NOT leaderboard-active)
        const isPlayerPage = document.body.classList.contains('results-shown') && !document.body.classList.contains('leaderboard-active');
        if (!isPlayerPage) return;

        // 2. ONLY show if we are NOT currently searching/loading another player
        if (isLoading || document.body.classList.contains('loading')) {
            console.log("[Notification] Skipping: currently loading or searching.");
            return;
        }

        // 3. Only show if user has been on the page for at least 2 seconds (as requested)
        if (!lastPlayerPageViewTime || Date.now() - lastPlayerPageViewTime < 2000) {
            console.log("[Notification] Skipping: page viewed for less than 2 seconds.");
            return;
        }

        const container = document.getElementById('new-match-notification');
        if (!container) return;


        const rawMapName = match.details?.mapName || 'Unknown Map';
        const displayMapName = rawMapName.replace('de_', '');
        const result = match.result || 'Match Finished';
        const eloChange = match.eloChange;

        // Stats
        const kills = parseInt(match.details?.kills || 0);
        const assists = parseInt(match.details?.assists || 0);
        const deaths = parseInt(match.details?.deaths || 0);
        const plusMinus = kills - deaths;
        const plusMinusSign = plusMinus > 0 ? '+' : '';
        let plusMinusClass = plusMinus > 0 ? 'win-color' : (plusMinus < 0 ? 'loss-color' : '');
        if (plusMinus === 0) plusMinusClass = '';

        let eloClass = '';
        let eloText = '';
        if (eloChange > 0) {
            eloClass = 'win';
            eloText = `+${eloChange} ELO`;
        } else if (eloChange < 0) {
            eloClass = 'loss';
            eloText = `${eloChange} ELO`;
        } else {
            eloText = '0 ELO';
        }

        // Fix map icon path: camelCase map name (e.g., Dust2)
        const camelMapName = displayMapName.charAt(0).toUpperCase() + displayMapName.slice(1).toLowerCase();
        const mapIcon = `static/maps/icons/${camelMapName}_icon.webp`;

        container.innerHTML = `
            <img src="${mapIcon}" class="notification-map-icon" onerror="this.src='static/maps/icons/unknown_icon.webp'">
            <div class="notification-content">
                <div class="notification-title">${result} - ${sanitizeHTML(displayMapName.toUpperCase())}</div>
                <div class="notification-details">
                    <span class="notification-stats">
                        ${kills}-${assists}-${deaths} <span class="${plusMinusClass}">(${plusMinusSign}${plusMinus})</span>
                    </span>
                    <span class="notification-elo ${eloClass}">${eloText}</span>
                </div>
            </div>
            <button class="notification-close" onclick="this.parentElement.classList.remove('show')">×</button>
        `;

        container.classList.add('show');

        // Auto hide after 8 seconds
        setTimeout(() => {
            container.classList.remove('show');
        }, 8000);
    }

    // --- Auto-load Pinned Player & URL Handling ---
    const urlParams = new URLSearchParams(window.location.search);
    let playerParam = urlParams.get('player');

    // Support faceitstats.gg/player=nickname
    if (!playerParam) {
        const path = window.location.pathname;
        if (path.includes('player=')) {
            playerParam = path.split('player=')[1].split('/')[0];
        }
    }

    const pinnedPlayer = localStorage.getItem('pinnedPlayer');

    if (playerParam) {
        console.log(`[AutoLoad] URL has player=${playerParam}. Loading...`);
        fetchStats(playerParam);
    } else if (pinnedPlayer) {
        console.log(`[AutoLoad] No URL param, found pinned: ${pinnedPlayer}. Loading...`);
        // Small delay to ensure everything is initialized
        setTimeout(() => {
            fetchStats(pinnedPlayer);
        }, 100);
    } else {
        console.log("[AutoLoad] No player in URL, no pinned player. Show hero.");
        // Ensure hero is visible if no player is being loaded
        document.body.classList.remove('results-shown', 'player-search-active', 'leaderboard-active');
    }
    // -------------------------------

    // Set dynamic footer year
    const footerYearEl = document.querySelector('.footer-year');
    if (footerYearEl) footerYearEl.textContent = new Date().getFullYear();

    // Use a small timeout to ensure theme logic has fully executed before fading out preloader
    setTimeout(() => {
        document.body.classList.remove('loading');
    }, 50);

    // Final safety fallback
    requestAnimationFrame(() => {
        if (document.body.classList.contains('loading')) {
            document.body.classList.remove('loading');
        }
    });
});
