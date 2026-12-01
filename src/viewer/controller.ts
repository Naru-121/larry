/**
 * What the mounted viewer can do, for commands and key bindings. The Viewer
 * fills these in while it is mounted; with no document open they are no-ops.
 */
export interface ViewerController {
  gotoPage: (page: number, smooth?: boolean) => void;
  scrollBy: (px: number) => void;
  screen: () => number;
  currentPage: () => number;
  numPages: () => number;
  searchNext: () => void;
  searchPrev: () => void;
}

const noop = () => {};
export const viewer: ViewerController = {
  gotoPage: noop,
  scrollBy: noop,
  screen: () => 600,
  currentPage: () => 1,
  numPages: () => 0,
  searchNext: noop,
  searchPrev: noop,
};
