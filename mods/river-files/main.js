// Herdr's files tree with a path search and a right-click menu; files open in center tabs.
import { View } from "gpui-kit";
import { props } from "herdr";
import { Panel } from "./panel.js";
import { Menu } from "./menu.js";
import { Preview } from "./preview.js";

const PARTS = { menu: Menu, preview: Preview };

export default class Files extends View {
  init(_props, cx) { this.part = new (PARTS[props()?.role] ?? Panel)(cx); }
  render(cx) { return this.part.render(cx); }
  close() { this.part.close(); }
}
