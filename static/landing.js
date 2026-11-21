document.addEventListener('DOMContentLoaded', () => {
    const searchInput = document.getElementById('nickname');
    const finalButton = document.getElementById('landing-final-search');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    finalButton?.addEventListener('click', () => {
        searchInput?.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'center' });
        window.setTimeout(() => searchInput?.focus({ preventScroll: true }), reduceMotion.matches ? 0 : 400);
    });

    if (!('IntersectionObserver' in window)) {
        document.querySelectorAll('.landing-reveal').forEach((section) => section.classList.add('is-visible'));
    } else {
        const revealObserver = new IntersectionObserver((entries, observer) => {
            entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                entry.target.classList.add('is-visible');
                observer.unobserve(entry.target);
            });
        }, { threshold: 0.08 });
        document.querySelectorAll('.landing-reveal').forEach((section) => revealObserver.observe(section));
    }

    const tagline = document.getElementById('landing-word-reveal');
    if (!tagline) return;
    const lines = tagline.innerHTML.split(/<br\s*\/?\s*>/i).map((line) => line.trim());
    tagline.innerHTML = lines.map((line) => line.split(/\s+/).map((word) => `<span class="word">${word}</span>`).join(' ')).join('<br>');
    const words = [...tagline.querySelectorAll('.word')];
    if (reduceMotion.matches) {
        words.forEach((word) => word.classList.add('is-active'));
        return;
    }

    let active = false;
    let scheduled = false;
    function updateWords() {
        scheduled = false;
        if (!active) return;
        const rect = tagline.getBoundingClientRect();
        const progress = Math.max(0, Math.min(1, (window.innerHeight * .78 - rect.top) / (window.innerHeight * .6 + rect.height)));
        const count = Math.floor(progress * words.length);
        words.forEach((word, index) => word.classList.toggle('is-active', index < count));
        if (count >= words.length) {
            window.removeEventListener('scroll', onScroll);
            window.removeEventListener('resize', onScroll);
            observer.disconnect();
        }
    }
    function onScroll() {
        if (!scheduled) {
            scheduled = true;
            requestAnimationFrame(updateWords);
        }
    }
    const observer = new IntersectionObserver((entries) => {
        if (!entries[0].isIntersecting || active) return;
        active = true;
        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('resize', onScroll);
        onScroll();
    }, { rootMargin: '0px 0px 15% 0px' });
    observer.observe(tagline);
});
