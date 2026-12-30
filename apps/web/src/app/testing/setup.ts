/** The test browser has no system theme, so the tests use the light one. */
window.matchMedia = () => Object.assign(new EventTarget(), { matches: false }) as MediaQueryList;
