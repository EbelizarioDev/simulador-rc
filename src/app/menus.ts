/**
 * The toolbar: one button per menu, each opening or closing its own panel, so the
 * page starts with a few rows and a row of buttons instead of every instrument,
 * every control and every selector at once.
 *
 * A menu is a name, its button (`data-menu="<name>"` in the toolbar) and the
 * element it shows. The state lives in the DOM (`hidden`, `aria-pressed`), nothing
 * is stored, and a menu that something else opens or closes — the calibration
 * panel and its `I` key — is kept honest with `set`.
 */

/** The menus, in the order the toolbar shows them. */
export const MENU_NAMES = ['instruments', 'aircraft', 'controls', 'input', 'lesson'] as const;
export type MenuName = (typeof MENU_NAMES)[number];

/** Which menus are open when the page starts: none; the owner opens what he needs. */
export const OPEN_AT_START: readonly MenuName[] = [];

export class Menus {
  private readonly buttons = new Map<MenuName, HTMLElement>();

  private readonly panels = new Map<MenuName, HTMLElement>();

  /**
   * `toggled` is called with the name after a click. A menu with no panel of its
   * own (`input`, drawn by the calibration overlay) passes `undefined` and handles
   * the click there.
   */
  constructor(
    toolbar: HTMLElement,
    panels: Readonly<Partial<Record<MenuName, HTMLElement>>>,
    private readonly toggled: (name: MenuName, open: boolean) => void,
  ) {
    for (const name of MENU_NAMES) {
      const button = toolbar.querySelector<HTMLElement>(`[data-menu="${name}"]`);
      if (button === null) {
        throw new Error(`index.html is missing the toolbar button for "${name}"`);
      }
      this.buttons.set(name, button);
      const panel = panels[name];
      if (panel !== undefined) {
        this.panels.set(name, panel);
      }
      // A focused button would take Space and Enter from the stick.
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => {
        button.blur();
        const open = !this.isOpen(name);
        this.set(name, open);
        this.toggled(name, open);
      });
      this.set(name, OPEN_AT_START.includes(name));
    }
  }

  isOpen(name: MenuName): boolean {
    return this.buttons.get(name)?.getAttribute('aria-pressed') === 'true';
  }

  /** Show or hide a menu and its button's state, without reporting a toggle. */
  set(name: MenuName, open: boolean): void {
    this.buttons.get(name)?.setAttribute('aria-pressed', String(open));
    const panel = this.panels.get(name);
    if (panel !== undefined) {
      panel.hidden = !open;
    }
  }
}
