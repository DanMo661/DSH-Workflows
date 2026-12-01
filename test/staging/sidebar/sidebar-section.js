      // ------------------------------------------------------------------
      // The sidebar row of the Tasks page reads 自动化与工作流 / "Automations & Workflows": the
      // Workflows tab lives on that page, and the name should say so. The label is the Host's,
      // with no hook to change it, so this is a DOM integration with the discipline of the
      // Tasks-page integrator above. SidebarRoot.tsx renders each panel as
      //   div.panelEntry > button[type=button].panelRow[aria-label={label}] >
      //     span.panelGlyph[aria-hidden=true] > svg   (the icon)
      //     span.panelTitle {label}                    (wide sidebar only; the rail is the icon alone)
      // and the class names are hashed at build time, so the row is found by structure: the
      // button whose accessible name is the Tasks page title in the current UI language (the
      // schedule.manager dictionary, the shipped spellings as fallbacks) and which carries the
      // icon. Wide, the official title span is hidden through a marker, our title renders through
      // a portal right after it and the accessible name follows; the rail is left alone.
      // ------------------------------------------------------------------
      const SIDEBAR_TITLES = ['自动化任务', 'Automation tasks']; // schedule.manager `title` as shipped
      const SIDEBAR_HIDE = 'data-dwf-sidebar-hide'; // marks the official title span while ours is shown
      const SIDEBAR_SLOT = 'data-dwf-sidebar-slot'; // our node, right after the official title span
      const SIDEBAR_POLL_MS = 1000; // looks again for the row while there is none (the sidebar may mount late)

      // Every spelling the Tasks page row may carry right now: the Host dictionary first.
      function scheduleTitles(resolveTitle) {
        let official = null;
        if (typeof resolveTitle === 'function') {
          try { official = resolveTitle(); } catch (error) { official = null; }
        }
        return new Set([official, ...SIDEBAR_TITLES].filter((title) => typeof title === 'string' && title !== ''));
      }

      // Imperative, idempotent edits to the sidebar row, for the resident SidebarLabel. `apply()`
      // finds the row and, while it shows a title, hides the official one, keeps a slot node in
      // place for our React portal and rewrites the accessible name; `release()` undoes exactly
      // that and `dispose()` also stops watching. React never rewrites what it does not own, so
      // the marker and the slot survive its in-place re-renders; a re-render that drops or
      // rebuilds the title (wide and rail forms, a language switch, a remount) is caught by the
      // observer on the list and applied again. `notify` runs one microtask after a change, so
      // the row is set right before the frame paints.
      function createSidebarIntegration(notify) {
        let found = null; // { button, nav }: the row located last
        let row = null; // { button, title, slot, had, value, mine }: what is relabelled, and what it was
        let watched = null; // the nav the observer is on
        let queued = false;
        let disposed = false;
        const schedule = () => {
          if (queued || disposed) return;
          queued = true;
          Promise.resolve().then(() => { queued = false; if (!disposed) notify(); });
        };
        const observer = new MutationObserver(schedule);

        function release() {
          if (!row) return;
          const { button, title, slot, had, value, mine } = row;
          row = null;
          if (slot && slot.parentNode) slot.parentNode.removeChild(slot);
          if (title && title.hasAttribute(SIDEBAR_HIDE)) title.removeAttribute(SIDEBAR_HIDE);
          // Only our own value is put back: one React wrote since (a language switch in the same
          // commit as our unmount) is the Host's and stays.
          if (button.getAttribute('aria-label') === mine) {
            if (had) button.setAttribute('aria-label', value);
            else button.removeAttribute('aria-label');
          }
        }

        // The glyph is the first span child holding an svg; the title is the first span after it
        // that is not ours (nothing, in the rail form). null when there is no glyph: not a row.
        const parts = (button) => {
          const children = Array.from(button.children);
          const glyph = children.findIndex((child) => child.tagName === 'SPAN' && child.querySelector('svg'));
          if (glyph === -1) return null;
          const title = children.slice(glyph + 1).find((child) => child.tagName === 'SPAN' && !child.hasAttribute(SIDEBAR_SLOT)) || null;
          return { title };
        };

        // A row we relabel keeps its identity through React's in-place re-renders although its
        // accessible name is ours by now; any other row is known by the official title only.
        function locate(titles) {
          if (row && row.button.isConnected) {
            const nav = row.button.closest('nav');
            if (nav) return { button: row.button, nav, ...parts(row.button) };
          }
          for (const button of Array.from(document.querySelectorAll('button[aria-label]'))) {
            if (!titles.has(button.getAttribute('aria-label'))) continue;
            const nav = button.closest('nav');
            const shape = parts(button);
            if (nav && shape) return { button, nav, ...shape };
          }
          return null;
        }

        function watch(nav) {
          if (watched === nav) return;
          observer.disconnect();
          watched = nav;
          // The list re-renders often: its subtree, and the one attribute of theirs we follow.
          observer.observe(nav, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label'] });
        }

        // Our node right after the official title; one that exists moves along with its portal.
        function placeSlot(button, title) {
          let node = Array.from(button.children).find((child) => child.hasAttribute(SIDEBAR_SLOT));
          if (!node) {
            node = document.createElement('span');
            node.setAttribute(SIDEBAR_SLOT, '');
          }
          if (node !== title.nextElementSibling) button.insertBefore(node, title.nextSibling);
          return node;
        }

        // Returns the state to show and report: { mode: integrated, slot }, { mode: narrow }
        // (the rail shows the icon alone and the Host's tooltip names it) or { mode: missing }.
        function apply({ label, titles }) {
          if (disposed) return { mode: 'idle' };
          const located = locate(titles);
          if (!located) {
            release();
            found = null;
            return { mode: 'missing', reason: 'no panel row titled ' + Array.from(titles).join(' / ') };
          }
          const { button, nav, title } = located;
          found = located;
          watch(nav);
          if (!title) {
            release();
            return { mode: 'narrow' };
          }
          if (!row || row.button !== button) {
            // First seen, or rebuilt by React: the accessible name on it right now is the Host's.
            release();
            const value = button.getAttribute('aria-label');
            row = { button, title: null, slot: null, had: value !== null, value, mine: null };
          } else if (titles.has(button.getAttribute('aria-label'))) {
            row.value = button.getAttribute('aria-label'); // React rewrote it (a language switch): the new original
          }
          if (row.title && row.title !== title && row.title.hasAttribute(SIDEBAR_HIDE)) row.title.removeAttribute(SIDEBAR_HIDE);
          row.title = title;
          if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
          row.mine = label;
          if (!title.hasAttribute(SIDEBAR_HIDE)) title.setAttribute(SIDEBAR_HIDE, '');
          row.slot = placeSlot(button, title);
          return { mode: 'integrated', slot: row.slot };
        }

        // Once a second while mounted: a list that mounts after we do, or is rebuilt elsewhere
        // (an observer on the old one hears nothing of that).
        function tick() {
          if (found && found.button.isConnected) return;
          schedule();
        }

        function dispose() {
          disposed = true;
          observer.disconnect();
          watched = null;
          release();
          found = null;
        }

        return { apply, tick, release, dispose };
      }

      // Resident in `shell.overlay` and at work on every panel (the sidebar is visible
      // everywhere). It holds the slot node our title renders into and reports what it sees
      // through reportSidebar: integrated, narrow, missing, released (the Tasks page is in the
      // fallback mode, which shows no tab, so the row keeps the Host's name), and idle once it
      // unmounts.
      const NO_MODE = { getSnapshot: () => 'idle', subscribe: () => () => {} };
      function SidebarLabel(props) {
        const t = props.t || identity;
        const label = t('sidebar.title');
        const [slot, setSlot] = useState(null); // the node our title renders into; null in the rail form
        const integration = useRef(null);
        const reported = useRef(''); // the last state sent to the diagnostics
        // The integrator's mode, live: 自动化与工作流 promises a tab, so in the fallback (standalone)
        // the row is the Host's again.
        const modeSource = props.integratorMode || NO_MODE;
        const standalone = React.useSyncExternalStore(modeSource.subscribe, modeSource.getSnapshot) === 'standalone';
        // What the DOM work reads, always from the render on screen (a language switch re-renders us).
        const latest = useRef({});
        latest.current = {
          label, standalone,
          titles: scheduleTitles(props.officialTitle),
          report: typeof props.reportSidebar === 'function' ? props.reportSidebar : null,
        };
        const sync = useCallback(() => {
          const current = latest.current;
          if (current.standalone) {
            integration.current.release();
            setSlot(null);
            const state = 'released';
            if (!current.report || reported.current === state) return;
            reported.current = state;
            current.report('released', 'the Tasks page is in the fallback mode');
            return;
          }
          const outcome = integration.current.apply(current);
          const node = outcome.slot || null;
          setSlot((prev) => (prev === node ? prev : node));
          const state = outcome.mode + ' ' + (outcome.reason || '');
          if (!current.report || reported.current === state) return;
          reported.current = state;
          current.report(outcome.mode, outcome.reason);
        }, []);

        useEffect(() => {
          integration.current = createSidebarIntegration(sync);
          const timer = setInterval(integration.current.tick, SIDEBAR_POLL_MS);
          sync();
          return () => {
            clearInterval(timer);
            integration.current.dispose();
            integration.current = null;
            reported.current = '';
            if (latest.current.report) latest.current.report('idle', '');
          };
        }, [sync]);
        // Our own copy may change without the Host touching the row (a dictionary reload), and so
        // may the integrator's mode.
        useEffect(() => { if (integration.current) sync(); }, [label, standalone, sync]);

        if (!slot) return null;
        return ReactDOM.createPortal(h('span', { className: 'dwf-sidebar-title' }, label), slot);
      }
