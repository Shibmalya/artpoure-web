(function () {
    try {
        const params = new URLSearchParams(window.location.search);
        const themeParam = params.get('theme');
        const theme = (themeParam === 'dark' || themeParam === 'light')
            ? themeParam
            : (localStorage.getItem('artpoure_theme') || 'light');
        document.documentElement.setAttribute('data-theme', theme);
        if (params.get('embed') === '1') {
            document.documentElement.classList.add('embedded-view');
        }
    } catch (e) {
        try {
            const saved = localStorage.getItem('artpoure_theme') || 'light';
            document.documentElement.setAttribute('data-theme', saved);
        } catch (_) {}
    }
})();
