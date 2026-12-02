import { mdiArrowDown, mdiArrowUp, mdiDelete } from "@mdi/js";
import { css, html, LitElement, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import memoizeOne from "memoize-one";
import { localizer } from "../localize";
import {
  array,
  assert,
  assign,
  boolean,
  enums,
  number,
  object,
  optional,
  string,
} from "superstruct";
import { fireEvent } from "../ha";
import type { LocalizeFunc } from "../ha";
import type { HaFormSchema, SchemaUnion } from "../ha";
import type { HomeAssistant } from "../ha";
import {
  DIN_RAIL_PANEL_MAX_COLUMNS,
  DIN_RAIL_PANEL_MAX_RAILS,
} from "../cards/din-rail-panel-card";
import type {
  DinRailPanelCardConfig,
  DinRailPanelModuleConfig,
} from "../cards/types";
import type { LovelaceCardEditor } from "../ha";
import { baseLovelaceCardConfig } from "../ha";
import {
  breakerDeviceSelector,
  entitiesByDevice,
  limitEntitySelector,
  precisionSelector,
  sensorSelector,
  switchEntitySelector,
  switchStyleSelector,
  switchStyleStruct,
  maxCurrentSelector,
  ratingEntitySelector,
  SHOW_READINGS_DEFAULTS,
  VOLTAGE_LIMIT_DEFAULTS,
  showReadingsSchema,
  voltageLimitsSchema,
} from "./din-rail-switch-card-editor";

const PANEL_THEMES = ["white", "black"] as const;
const SCREWS = ["random", "perfectionist"] as const;

const moduleStruct = object({
  entity: optional(string()),
  device: optional(string()),
  name: optional(string()),
  power_entity: optional(string()),
  current_entity: optional(string()),
  voltage_entity: optional(string()),
  rating_entity: optional(string()),
  max_current: optional(number()),
});

const cardConfigStruct = assign(
  baseLovelaceCardConfig,
  object({
    title: optional(string()),
    title_color: optional(string()),
    columns: optional(number()),
    switch_style: optional(switchStyleStruct),
    panel_theme: optional(enums(PANEL_THEMES)),
    screws: optional(enums(SCREWS)),
    precision: optional(number()),
    voltage_low: optional(number()),
    voltage_high: optional(number()),
    show_power: optional(boolean()),
    show_current: optional(boolean()),
    show_voltage: optional(boolean()),
    zoom_on_hover: optional(boolean()),
    show_totals: optional(boolean()),
    show_total_power: optional(boolean()),
    show_total_current: optional(boolean()),
    show_total_voltage: optional(boolean()),
    total_power_entity: optional(string()),
    total_current_entity: optional(string()),
    total_voltage_entity: optional(string()),
    modules: array(moduleStruct),
    theme: optional(string()),
  })
);

// The form of a module. With a device, its entity pickers offer only the
// entities of that device (`include`).
const moduleSchema = (include: string[] | undefined) =>
  [
    { name: "device", selector: breakerDeviceSelector },
    {
      name: "entity",
      required: true,
      selector: limitEntitySelector(switchEntitySelector, include),
    },
    { name: "name", selector: { text: {} } },
    {
      name: "power_entity",
      selector: limitEntitySelector(sensorSelector("power"), include),
    },
    {
      name: "current_entity",
      selector: limitEntitySelector(sensorSelector("current"), include),
    },
    {
      name: "voltage_entity",
      selector: limitEntitySelector(sensorSelector("voltage"), include),
    },
    {
      name: "rating_entity",
      selector: limitEntitySelector(ratingEntitySelector, include),
    },
    { name: "max_current", selector: maxCurrentSelector },
  ] as const satisfies HaFormSchema[];

type ModuleSchema = ReturnType<typeof moduleSchema>;

// The key of the form of a module without a device
const NO_DEVICE: string[] = [];

@customElement("din-rail-panel-card-editor")
export class DinRailPanelCardEditor
  extends LitElement
  implements LovelaceCardEditor
{
  @property({ attribute: false }) public hass?: HomeAssistant;

  @state() private _config?: DinRailPanelCardConfig;

  // The module whose form is open
  @state() private _expandedModule?: number;

  private _entitiesByDevice = memoizeOne(entitiesByDevice);

  // The forms of the modules, by the entities they offer
  private _moduleSchemas = new WeakMap<string[], ModuleSchema>();

  private _moduleSchema(module: DinRailPanelModuleConfig): ModuleSchema {
    const include = module.device
      ? (this._entitiesByDevice(this.hass!.entities).get(module.device) ?? [])
      : NO_DEVICE;
    let schema = this._moduleSchemas.get(include);
    if (!schema) {
      schema = moduleSchema(include === NO_DEVICE ? undefined : include);
      this._moduleSchemas.set(include, schema);
    }
    return schema;
  }

  public setConfig(config: DinRailPanelCardConfig): void {
    assert(config, cardConfigStruct);
    this._config = config;
  }

  private _schema = memoizeOne(
    (localize: LocalizeFunc) =>
      [
        { name: "title", selector: { text: {} } },
        { name: "title_color", selector: { ui_color: {} } },
        {
          name: "panel_theme",
          selector: {
            select: {
              mode: "dropdown" as const,
              options: PANEL_THEMES.map((theme) => ({
                value: theme,
                label: localize(
                  `ui.panel.lovelace.editor.card.din-rail-panel.panel_theme_options.${theme}`
                ),
              })),
            },
          },
        },
        {
          name: "screws",
          selector: {
            select: {
              mode: "dropdown" as const,
              options: SCREWS.map((screws) => ({
                value: screws,
                label: localize(
                  `ui.panel.lovelace.editor.card.din-rail-panel.screws_options.${screws}`
                ),
              })),
            },
          },
        },
        {
          name: "columns",
          selector: {
            number: {
              min: 1,
              max: DIN_RAIL_PANEL_MAX_COLUMNS,
              step: 1,
              mode: "slider",
            },
          },
        },
        { name: "switch_style", selector: switchStyleSelector(localize) },
        { name: "precision", selector: precisionSelector },
        ...showReadingsSchema,
        { name: "zoom_on_hover", selector: { boolean: {} } },
        { name: "show_totals", selector: { boolean: {} } },
        { name: "show_total_power", selector: { boolean: {} } },
        { name: "show_total_current", selector: { boolean: {} } },
        { name: "show_total_voltage", selector: { boolean: {} } },
        { name: "total_power_entity", selector: sensorSelector("power") },
        { name: "total_current_entity", selector: sensorSelector("current") },
        { name: "total_voltage_entity", selector: sensorSelector("voltage") },
        voltageLimitsSchema,
        { name: "theme", selector: { theme: {} } },
      ] as const satisfies HaFormSchema[]
  );

  protected render() {
    if (!this.hass || !this._config) {
      return nothing;
    }
    const data = {
      columns: DIN_RAIL_PANEL_MAX_COLUMNS,
      switch_style: "din",
      panel_theme: "white",
      screws: "random",
      zoom_on_hover: true,
      show_totals: true,
      show_total_power: true,
      show_total_current: true,
      show_total_voltage: true,
      ...SHOW_READINGS_DEFAULTS,
      ...VOLTAGE_LIMIT_DEFAULTS,
      ...this._config,
    };
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${data}
        .schema=${this._schema(localizer(this.hass))}
        .computeLabel=${this._computeLabelCallback}
        @value-changed=${this._valueChanged}
      ></ha-form>
      ${this._renderModules()}
    `;
  }

  static styles = css`
    .modules {
      display: flex;
      flex-direction: column;
      gap: var(--ha-space-2);
      margin-top: var(--ha-space-6);
    }
    .title {
      font-size: var(--ha-font-size-l);
      font-weight: var(--ha-font-weight-medium);
    }
    .helper {
      color: var(--secondary-text-color);
      font-size: var(--ha-font-size-s);
    }
    .actions {
      display: flex;
      align-items: center;
      color: var(--secondary-text-color);
    }
    ha-expansion-panel ha-form {
      display: block;
      padding: var(--ha-space-2) 0 var(--ha-space-3);
    }
    ha-button {
      align-self: flex-start;
    }
  `;

  private _renderModules() {
    const localize = localizer(this.hass!);
    const modules = this._config!.modules ?? [];
    const columns = this._config!.columns ?? DIN_RAIL_PANEL_MAX_COLUMNS;
    const full = modules.length >= columns * DIN_RAIL_PANEL_MAX_RAILS;
    return html`
      <div class="modules">
        <div class="title">
          ${localize("ui.panel.lovelace.editor.card.din-rail-panel.modules")}
        </div>
        <div class="helper">
          ${localize(
            "ui.panel.lovelace.editor.card.din-rail-panel.modules_helper",
            { rails: DIN_RAIL_PANEL_MAX_RAILS, columns }
          )}
        </div>
        ${modules.map(
          (module, index) => html`
            <ha-expansion-panel
              outlined
              .header=${this._moduleTitle(module, index)}
              .expanded=${this._expandedModule === index}
              data-index=${index}
              @expanded-changed=${this._moduleExpandedChanged}
            >
              <div slot="icons" class="actions" @click=${this._stopPropagation}>
                <ha-icon-button
                  .label=${localize(
                    "ui.panel.lovelace.editor.card.din-rail-panel.move_up"
                  )}
                  .path=${mdiArrowUp}
                  .disabled=${index === 0}
                  data-index=${index}
                  data-to=${index - 1}
                  @click=${this._moveModule}
                ></ha-icon-button>
                <ha-icon-button
                  .label=${localize(
                    "ui.panel.lovelace.editor.card.din-rail-panel.move_down"
                  )}
                  .path=${mdiArrowDown}
                  .disabled=${index === modules.length - 1}
                  data-index=${index}
                  data-to=${index + 1}
                  @click=${this._moveModule}
                ></ha-icon-button>
                <ha-icon-button
                  .label=${localize(
                    "ui.panel.lovelace.editor.card.din-rail-panel.remove_module"
                  )}
                  .path=${mdiDelete}
                  data-index=${index}
                  @click=${this._removeModule}
                ></ha-icon-button>
              </div>
              <ha-form
                .hass=${this.hass}
                .data=${module}
                .schema=${this._moduleSchema(module)}
                .computeLabel=${this._computeModuleLabel}
                data-index=${index}
                @value-changed=${this._moduleChanged}
              ></ha-form>
            </ha-expansion-panel>
          `
        )}
        <ha-button .disabled=${full} @click=${this._addModule}>
          ${localize("ui.panel.lovelace.editor.card.din-rail-panel.add_module")}
        </ha-button>
      </div>
    `;
  }

  private _moduleTitle(module: DinRailPanelModuleConfig, index: number) {
    const stateObj = module.entity
      ? this.hass!.states[module.entity]
      : undefined;
    return (
      module.name ||
      (stateObj ? this.hass!.formatEntityName(stateObj, undefined) : "") ||
      module.entity ||
      localizer(this.hass!)(
        "ui.panel.lovelace.editor.card.din-rail-panel.module",
        {
          number: index + 1,
        }
      )
    );
  }

  private _setModules(modules: DinRailPanelModuleConfig[]): void {
    fireEvent(this, "config-changed", {
      config: { ...this._config!, modules },
    });
  }

  private _moduleChanged(ev: CustomEvent): void {
    ev.stopPropagation();
    const index = Number((ev.currentTarget as HTMLElement).dataset.index);
    const modules = [...this._config!.modules];
    modules[index] = ev.detail.value;
    this._setModules(modules);
  }

  private _moduleExpandedChanged(ev: CustomEvent): void {
    const index = Number((ev.currentTarget as HTMLElement).dataset.index);
    if (ev.detail.expanded) {
      this._expandedModule = index;
    } else if (this._expandedModule === index) {
      this._expandedModule = undefined;
    }
  }

  private _addModule(): void {
    const modules = [...(this._config!.modules ?? []), { entity: "" }];
    this._expandedModule = modules.length - 1;
    this._setModules(modules);
  }

  private _moveModule(ev: Event): void {
    const { index, to } = (ev.currentTarget as HTMLElement).dataset;
    const modules = [...this._config!.modules];
    const [module] = modules.splice(Number(index), 1);
    modules.splice(Number(to), 0, module);
    if (this._expandedModule === Number(index)) {
      this._expandedModule = Number(to);
    }
    this._setModules(modules);
  }

  private _removeModule(ev: Event): void {
    const index = Number((ev.currentTarget as HTMLElement).dataset.index);
    const modules = this._config!.modules.filter((_, i) => i !== index);
    this._expandedModule = undefined;
    this._setModules(modules);
  }

  // The buttons of a module do not open or close its form
  private _stopPropagation(ev: Event): void {
    ev.stopPropagation();
  }

  private _computeModuleLabel = (schema: ModuleSchema[number]) => {
    switch (schema.name) {
      case "entity":
        return localizer(this.hass!)(
          "ui.panel.lovelace.editor.card.din-rail-switch.switch_entity"
        );
      case "name":
        return localizer(this.hass!)(
          "ui.panel.lovelace.editor.card.generic.name"
        );
      default:
        return localizer(this.hass!)(
          `ui.panel.lovelace.editor.card.din-rail-switch.${schema.name}`
        );
    }
  };

  private _valueChanged(ev: CustomEvent): void {
    const config = { ...ev.detail.value } as DinRailPanelCardConfig;
    config.modules = config.modules ?? [];
    fireEvent(this, "config-changed", { config });
  }

  private _computeLabelCallback = (
    schema: SchemaUnion<ReturnType<typeof this._schema>>
  ) => {
    switch (schema.name) {
      case "switch_style":
      case "show_power":
      case "show_current":
      case "show_voltage":
      case "precision":
      case "voltage_low":
      case "voltage_high":
        return localizer(this.hass!)(
          `ui.panel.lovelace.editor.card.din-rail-switch.${schema.name}`
        );
      case "columns":
      case "title_color":
      case "panel_theme":
      case "screws":
      case "zoom_on_hover":
      case "show_totals":
      case "show_total_power":
      case "show_total_current":
      case "show_total_voltage":
      case "total_power_entity":
      case "total_current_entity":
      case "total_voltage_entity":
        return localizer(this.hass!)(
          `ui.panel.lovelace.editor.card.din-rail-panel.${schema.name}`
        );
      default:
        return localizer(this.hass!)(
          `ui.panel.lovelace.editor.card.generic.${schema.name}`
        );
    }
  };
}

declare global {
  interface HTMLElementTagNameMap {
    "din-rail-panel-card-editor": DinRailPanelCardEditor;
  }
}
