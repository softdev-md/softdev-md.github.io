// Small helpers of the interface that Blazor has no way to do itself.
(() => {
    // A drag goes on when the pointer leaves the element: every element with `data-capture` keeps the pointer.
    document.addEventListener('pointerdown', event => {
        const element = event.target.closest?.('[data-capture]');
        if (element && event.button === 0 && !event.target.closest('button')) element.setPointerCapture(event.pointerId);
    }, true);

    // The menus act as those of a desktop: once one is open, moving over the others opens them. Ant Design has one trigger
    // for all the levels, a click or the pointer, so the pointer clicks for the user. A click on the title of an open list
    // closes it, and nothing in the page says whose list is open, so the last pressed title of each level is remembered.
    const TITLES = '.ms-menu .ant-menu-submenu-title, .main-menu .ant-menu-submenu-title', pressed = { bar: null, list: null };
    const levelOf = title => title.closest('.ms-menu') ? 'list' : 'bar';
    const isOpen = level => [...document.querySelectorAll(level === 'bar' ? '.ms-menu[class*="placement-bottom"]' : '.ms-menu:not([class*="placement-bottom"])')]
        .some(popup => popup.offsetParent !== null && !/-hidden|-leave/.test(popup.className));
    const press = title => { for (const type of ['mousedown', 'mouseup', 'click']) title.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window })); };
    let waiting;
    document.addEventListener('pointerdown', event => {
        // A press outside closes only the inner list, so the list of the bar is closed after it.
        if (event.target.closest?.('.ms-menu, .main-menu') || !isOpen('list')) return;
        clearTimeout(waiting);
        setTimeout(() => { if (isOpen('bar') && pressed.bar?.title.isConnected) press(pressed.bar.title); }, 200);
    }, true);
    document.addEventListener('click', event => {
        const title = event.target.closest?.(TITLES);
        if (!title) return;
        const level = levelOf(title), last = pressed[level], isSame = last?.title === title;
        // The user presses a title that the pointer has just opened: the list stays. An inner list is never closed by its title.
        if (event.isTrusted && isSame && (last.isHover && performance.now() - last.at < 500 || level === 'list' && isOpen(level))) { event.stopImmediatePropagation(); return; }
        pressed[level] = { title, at: performance.now(), isHover: !event.isTrusted };
    }, true);
    document.addEventListener('pointerover', event => {
        if (event.pointerType !== 'mouse') return;
        const title = event.target.closest?.(TITLES);
        // The pointer moves between the text and the edge of the same title.
        if (title && title.contains(event.relatedTarget)) return;
        clearTimeout(waiting);
        if (!title || title.parentElement.classList.contains('ant-menu-submenu-disabled')) return;
        const level = levelOf(title);
        if (level === 'bar' && !isOpen('bar')) return;
        waiting = setTimeout(() => {
            const last = pressed[level];
            // The list of this title is open already, or is about to appear.
            if (last?.title === title && (isOpen(level) || performance.now() - last.at < 500)) return;
            press(title);
        }, level === 'bar' ? 0 : 120);
    });

    window.studioFramework = {
        boundsOf: element => { const { left, top, width, height } = element.getBoundingClientRect(); return [left, top, width || 1, height || 1]; },
        read: key => { try { return localStorage.getItem(key); } catch { return null; } },
        write: (key, value) => { try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch { /* a private window has no storage */ } },
        language: () => navigator.language,
        setLanguage: language => { document.documentElement.lang = language; },
        /** Tells the .NET side when the window becomes narrow or wide. */
        watchWidth: (receiver, width) => { const query = matchMedia(`(max-width: ${width}px)`), tell = () => receiver.invokeMethodAsync('WidthChanged', query.matches); query.addEventListener('change', tell); return query.matches; },
        // Enter sends the form of a field with several lines, Shift+Enter begins a new line; on a phone the button sends.
        sendOnEnter: field => field?.addEventListener('keydown', event => { if (event.key !== 'Enter' || event.shiftKey || event.isComposing || matchMedia('(pointer: coarse)').matches) return; event.preventDefault(); field.form.requestSubmit(); }),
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
