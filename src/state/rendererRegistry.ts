import type { Renderer } from '../gl/Renderer';

/** The preview renderer, registered by the stage canvas so actions (export) can use it. */
let current: Renderer | null = null;
export const setRenderer = (r: Renderer | null) => (current = r);
export const getRenderer = () => current;
