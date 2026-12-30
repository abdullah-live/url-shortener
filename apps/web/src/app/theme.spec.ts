import { TestBed } from '@angular/core/testing';
import { ThemeService } from './services/theme.service';

describe('ThemeService', () => {
  const page = document.documentElement.style;
  let system: EventTarget;

  function open(systemIsDark: boolean) {
    system = Object.assign(new EventTarget(), { matches: systemIsDark });
    vi.spyOn(window, 'matchMedia').mockReturnValue(system as MediaQueryList);
    return TestBed.inject(ThemeService);
  }

  function changeSystem(dark: boolean) {
    system.dispatchEvent(Object.assign(new Event('change'), { matches: dark }));
  }

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    page.colorScheme = '';
  });

  it('follows the system when nothing is chosen', () => {
    const service = open(true);
    expect(service.theme()).toBe('dark');
    changeSystem(false);
    expect(service.theme()).toBe('light');
    expect(page.colorScheme).toBeFalsy();
  });

  it('saves the other theme and keeps it when the system changes', () => {
    const service = open(false);
    service.switch();
    expect(service.theme()).toBe('dark');
    expect(page.colorScheme).toBe('dark');
    expect(localStorage.getItem('theme')).toBe('dark');
    changeSystem(true);
    changeSystem(false);
    expect(service.theme()).toBe('dark');
  });

  it('follows the system again after switching back', () => {
    const service = open(false);
    service.switch();
    service.switch();
    expect(localStorage.getItem('theme')).toBeNull();
    expect(page.colorScheme).toBeFalsy();
    changeSystem(true);
    expect(service.theme()).toBe('dark');
  });

  it('uses the choice from an earlier visit', () => {
    page.colorScheme = 'dark';
    expect(open(false).theme()).toBe('dark');
  });
});
