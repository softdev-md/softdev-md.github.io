// Small helpers of the interface that Blazor has no way to do itself.
(() => {
    // A drag goes on when the pointer leaves the element: every element with `data-capture` keeps the pointer.
    document.addEventListener('pointerdown', event => {
        const element = event.target.closest?.('[data-capture]');
        if (element && event.button === 0 && !event.target.closest('button')) element.setPointerCapture(event.pointerId);
    }, true);

    // The theme is on the page before anything is drawn: the script names the place where the application remembers it.
    const root = document.documentElement, script = document.currentScript, system = matchMedia('(prefers-color-scheme: light)');
    let theme, sheet;
    const showTheme = () => {
        const name = theme === 'system' ? (system.matches ? 'light' : 'dark') : theme;
        if (root.dataset.theme === name) return;
        root.dataset.theme = name;
        const before = sheet;
        sheet = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: new URL(`antd.${name}.css`, script.src).href });
        sheet.setAttribute('blocking', 'render');
        sheet.onload = sheet.onerror = () => before?.remove();
        document.head.append(sheet);
        const paint = () => document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--ws-panel').trim() || '#1c1c1e');
        document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', paint, { once: true }) : paint();
        window.dispatchEvent(new Event('ws-theme'));
    };
    const useTheme = name => { theme = ['light', 'system'].includes(name) ? name : 'dark'; showTheme(); };
    system.addEventListener('change', showTheme);
    try { useTheme(localStorage.getItem(script.dataset.theme)); } catch { useTheme('dark'); }

    window.workflowFramework = {
        /** Shows a theme: dark, light, or system for the one of the device. */
        useTheme,
        isLight: () => root.dataset.theme === 'light',
        boundsOf: element => { const { left, top, width, height } = element.getBoundingClientRect(); return [left, top, width || 1, height || 1]; },
        read: key => { try { return localStorage.getItem(key); } catch { return null; } },
        write: (key, value) => { try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch { /* a private window has no storage */ } },
        language: () => navigator.language,
        setLanguage: language => { document.documentElement.lang = language; },
        /** Tells the .NET side when the window becomes narrow or wide. */
        watchWidth: (receiver, width) => { const query = matchMedia(`(max-width: ${width}px)`), tell = () => receiver.invokeMethodAsync('WidthChanged', query.matches); query.addEventListener('change', tell); return query.matches; },
        scrollToEnd: element => { if (element) element.scrollTop = element.scrollHeight; },
        reveal: element => element?.scrollIntoView({ block: 'nearest' }),
        /** Puts the cursor into a field of a dialog that is still opening; the dialog takes the focus itself a moment later, so the field takes it back. */
        focus: element => {
            const until = performance.now() + 700;
            let isTaken = false;
            document.addEventListener('pointerdown', () => { isTaken = true; }, { once: true });
            const hold = () => { if (isTaken || !element?.isConnected) return; if (document.activeElement !== element) element.focus(); if (performance.now() < until) requestAnimationFrame(hold); };
            hold();
        },
        select: element => { element?.focus(); element?.select?.(); },
    };
})();
