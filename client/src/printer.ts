// Impresora térmica Bluetooth de la cocina (Web Bluetooth +
// ESC/POS), todo del lado del cliente: la conexión vive SOLO en
// el aparato de cocina que el personal empareja — nada de la
// impresora se guarda en el servidor ni se comparte entre
// aparatos. El módulo separa tres piezas:
//
// 1) La codificación del texto a bytes CP850 (la página de códigos
//    que cubre español y francés completos: á é í ó ú ñ ¡ ¿ à è ê
//    ç ë…), elegida en la impresora con ESC t 2 al inicio de cada
//    ticket. Lo que no exista en CP850 se transcribe a ASCII
//    cercano (comillas curvas, guiones largos, viñetas, €) para
//    que jamás salga un byte UTF-8 multibyte crudo al papel.
//
// 2) El constructor ESC/POS de la comanda y del ticket de prueba:
//    funciones PURAS que devuelven los bytes exactos, probables
//    sin hardware (la suite IMPRESORA los afirma byte a byte).
//
// 3) El gestor de conexión (singleton): pide el aparato con el
//    selector del navegador, descubre el primer servicio /
//    característica escribible entre los UUID típicos de las
//    impresoras ESC/POS BLE, recuerda esa elección por aparato y
//    escribe en trozos de ≤180 bytes por seguridad de MTU.

import { useSyncExternalStore } from "react";

// ---------- Tipos mínimos de Web Bluetooth ----------
//
// La lib DOM de TypeScript no trae los tipos de Bluetooth, así
// que aquí van solo las superficies que el módulo usa, en forma
// estructural: el navegador real (Chrome/Android, Bluefy en
// iPhone) cumple este contrato.

export interface BleCharacteristicLike {
  uuid: string;
  properties: {
    write?: boolean;
    writeWithoutResponse?: boolean;
  };
  writeValue(value: BufferSource): Promise<void>;
  writeValueWithoutResponse?(value: BufferSource): Promise<void>;
}

export interface BleServiceLike {
  uuid: string;
  getCharacteristics(): Promise<BleCharacteristicLike[]>;
  getCharacteristic(uuid: string): Promise<BleCharacteristicLike>;
}

export interface BleServerLike {
  connected: boolean;
  connect(): Promise<BleServerLike>;
  disconnect(): void;
  getPrimaryServices(): Promise<BleServiceLike[]>;
  getPrimaryService(uuid: string): Promise<BleServiceLike>;
}

export interface BleDeviceLike {
  id: string;
  name?: string;
  gatt?: BleServerLike;
  addEventListener(
    type: "gattserverdisconnected",
    listener: () => void,
  ): void;
  removeEventListener(
    type: "gattserverdisconnected",
    listener: () => void,
  ): void;
}

export interface BluetoothLike {
  requestDevice(options: {
    acceptAllDevices?: boolean;
    optionalServices?: string[];
  }): Promise<BleDeviceLike>;
  getDevices?: () => Promise<BleDeviceLike[]>;
}

function getBluetooth(): BluetoothLike | null {
  if (typeof navigator === "undefined") return null;
  const nav = navigator as Navigator & { bluetooth?: BluetoothLike };
  return nav.bluetooth ?? null;
}

// ¿El navegador trae Web Bluetooth? Safari de iPhone/iPad NO lo
// trae (por eso el panel guía hacia Bluefy o hacia un Android con
// Chrome); sin la API no se muestra ningún botón muerto.
export function bluetoothSupported(): boolean {
  return getBluetooth() != null;
}

// ---------- UUID de servicios BLE típicos de impresoras ESC/POS ----------
//
// La búsqueda al conectar es AMPLIA (acceptAllDevices) y estos
// UUID van como optionalServices para poder abrirlos después:
// son los servicios serie/UART que usan las impresoras térmicas
// Bluetooth más comunes (genéricas chinas, tipo HM-10, ISSC,
// Nordic UART y los propietarios frecuentes).
export const PRINTER_SERVICE_UUIDS: string[] = [
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "000018f0-0000-1000-8000-00805f9b34fb",
  "0000ae30-0000-1000-8000-00805f9b34fb",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455", // ISSC transparent serial
  "0000fff0-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb", // HM-10 serial
  "0000ae00-0000-1000-8000-00805f9b34fb",
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e", // Nordic UART
  "0000ff10-0000-1000-8000-00805f9b34fb",
  "0000ffe5-0000-1000-8000-00805f9b34fb",
];

// ---------- Codificación CP850 ----------
//
// Mapa de los caracteres latinos que la cocina necesita (español
// y francés completos) a su byte en CP850. Cualquier otro
// carácter pasa por la transcripción segura de abajo; lo que ni
// así tenga equivalente sale como «?» — nunca un byte suelto de
// UTF-8, que en la impresora se vería como basura.
const CP850: Record<string, number> = {
  "Ç": 0x80, "ü": 0x81, "é": 0x82, "â": 0x83, "ä": 0x84,
  "à": 0x85, "å": 0x86, "ç": 0x87, "ê": 0x88, "ë": 0x89,
  "è": 0x8a, "ï": 0x8b, "î": 0x8c, "ì": 0x8d, "Ä": 0x8e,
  "Å": 0x8f, "É": 0x90, "æ": 0x91, "Æ": 0x92, "ô": 0x93,
  "ö": 0x94, "ò": 0x95, "û": 0x96, "ù": 0x97, "ÿ": 0x98,
  "Ö": 0x99, "Ü": 0x9a, "ø": 0x9b, "£": 0x9c, "Ø": 0x9d,
  "×": 0x9e, "á": 0xa0, "í": 0xa1, "ó": 0xa2, "ú": 0xa3,
  "ñ": 0xa4, "Ñ": 0xa5, "ª": 0xa6, "º": 0xa7, "¿": 0xa8,
  "®": 0xa9, "¬": 0xaa, "½": 0xab, "¼": 0xac, "¡": 0xad,
  "«": 0xae, "»": 0xaf, "Á": 0xb5, "Â": 0xb6, "À": 0xb7,
  "Ê": 0xd2, "Ë": 0xd3, "È": 0xd4, "Í": 0xd6, "Î": 0xd7,
  "Ï": 0xd8, "Ì": 0xde, "Ó": 0xe0, "Ô": 0xe2, "Ò": 0xe3,
  "õ": 0xe4, "Õ": 0xe5, "µ": 0xe6, "Ú": 0xe9, "Û": 0xea,
  "Ù": 0xeb, "ý": 0xec, "Ý": 0xed, "´": 0xef, "±": 0xf1,
  "¾": 0xf3, "¶": 0xf4, "§": 0xf5, "÷": 0xf6, "°": 0xf8,
  "·": 0xfa, "¹": 0xfb, "³": 0xfc, "²": 0xfd,
};

// Transcripción segura para lo que CP850 no tiene: puntuación
// «bonita» de los textos de la app a su equivalente de papel.
const TRANSLITERATION: Record<string, string> = {
  "‘": "'", "’": "'", "‚": ",",
  "“": '"', "”": '"', "„": '"',
  "–": "-", "—": "-", "•": "·",
  "…": "...", "€": "EUR", "→": "->",
  "✓": "OK", "★": "*",
};

// Un carácter → sus bytes CP850 (1 byte, o varios si la
// transcripción lo expande, p. ej. «…» → «...»).
export function encodeChar(char: string): number[] {
  const code = char.codePointAt(0) ?? 0x3f;
  if (code >= 0x20 && code <= 0x7e) return [code];
  if (char === "\n") return [0x0a];
  const direct = CP850[char];
  if (direct != null) return [direct];
  const plain = TRANSLITERATION[char];
  if (plain != null) return encodeText(plain);
  // Último recurso: quitar el acento (NFD) y quedarse con la
  // letra base si es ASCII («ő» → «o»); si ni eso, «?».
  const base = [...char.normalize("NFD")].filter((c) => { const cp = c.codePointAt(0) ?? 0; return cp < 0x300 || cp > 0x36f; }).join("");
  // (fuera las marcas diacriticas U+0300-U+036F tras el NFD)
  if (base.length === 1) {
    const baseCode = base.codePointAt(0) ?? 0;
    if (baseCode >= 0x20 && baseCode <= 0x7e) return [baseCode];
  }
  return [0x3f];
}

export function encodeText(text: string): number[] {
  const bytes: number[] = [];
  for (const char of text) bytes.push(...encodeChar(char));
  return bytes;
}

// ---------- Constructor ESC/POS (puro) ----------

const ESC = 0x1b;
const GS = 0x1d;

export type PaperWidth = 58 | 80;

export function paperColumns(width: PaperWidth): number {
  return width === 80 ? 48 : 32;
}

class TicketBuilder {
  private bytes: number[] = [];
  constructor(private readonly cols: number) {}

  raw(...values: number[]): this {
    this.bytes.push(...values);
    return this;
  }
  // Inicializa la impresora y elige CP850 (ESC t 2) para que los
  // acentos salgan como en la tabla de arriba.
  init(): this {
    return this.raw(ESC, 0x40, ESC, 0x74, 0x02);
  }
  align(mode: 0 | 1 | 2): this {
    return this.raw(ESC, 0x61, mode);
  }
  bold(on: boolean): this {
    return this.raw(ESC, 0x45, on ? 1 : 0);
  }
  // Tamaño del texto: GS ! n con los bits de ancho/alto (0-7).
  size(widthMul: number, heightMul: number): this {
    const w = Math.max(0, Math.min(7, widthMul - 1));
    const h = Math.max(0, Math.min(7, heightMul - 1));
    return this.raw(GS, 0x21, (w << 4) | h);
  }
  text(value: string): this {
    this.bytes.push(...encodeText(value));
    return this;
  }
  line(value = ""): this {
    return this.text(value).raw(0x0a);
  }
  // Una línea de texto con corte de palabras al ancho del papel
  // y sangría colgante para las continuaciones.
  wrapped(value: string, indent = ""): this {
    const words = value.split(/\s+/).filter((word) => word.length > 0);
    if (words.length === 0) return this.line();
    let current = "";
    let first = true;
    const room = () =>
      this.cols - (first ? 0 : indent.length);
    const flush = () => {
      this.line((first ? "" : indent) + current);
      current = "";
      first = false;
    };
    for (const word of words) {
      if (current === "") {
        // Una palabra más larga que el papel se parte a la fuerza.
        if (word.length > room()) {
          let rest = word;
          while (rest.length > room()) {
            const take = room();
            current = rest.slice(0, take);
            flush();
            rest = rest.slice(take);
          }
          current = rest;
          continue;
        }
        current = word;
        continue;
      }
      if (current.length + 1 + word.length <= room()) {
        current += " " + word;
      } else {
        flush();
        if (word.length > room()) {
          let rest = word;
          while (rest.length > room()) {
            const take = room();
            current = rest.slice(0, take);
            flush();
            rest = rest.slice(take);
          }
          current = rest;
        } else {
          current = word;
        }
      }
    }
    if (current !== "" || first) flush();
    return this;
  }
  rule(char = "-"): this {
    return this.line(char.repeat(this.cols));
  }
  feed(lines: number): this {
    return this.raw(ESC, 0x64, lines);
  }
  // Corte con avance (GS V 66): las impresoras sin cuchilla o sin
  // soporte simplemente avanzan el papel; el avance extra de
  // arriba garantiza que el ticket salga completo en ambos casos.
  cut(): this {
    return this.raw(GS, 0x56, 0x42, 0x00);
  }
  build(): Uint8Array {
    return new Uint8Array(this.bytes);
  }
}

// Las etiquetas del ticket llegan ya traducidas desde la vista
// (la cocina imprime en el idioma que eligió en la app); el
// constructor solo pone los bytes.
export interface OrderTicketStrings {
  brand: string; // «MARIACHI DELIVERY»
  eatHere: string; // «Comer aquí»
  takeaway: string; // «Para llevar»
  deliveryBasic: string; // «Delivery básico»
  deliveryExpress: string; // «Delivery Exprés»
  noteLabel: string; // «NOTAS»
  totalLabel: string; // «Total»
  // Encabezado del bloque de Mariachi Market (fusión del
  // carrito); opcional para no tocar los tickets de siempre.
  marketTitle?: string; // «MARIACHI MARKET»
}

export interface OrderTicketLine {
  count: number;
  dish: string;
  // Filas «campo: valor» ya desglosadas (opciones, extras…).
  details: [string, string][];
  // Los «sin…» de la línea, para gritarlos en su propia línea.
  removals: string[];
}

export interface OrderTicketData {
  code: string;
  branch: string;
  fulfillment: string; // «recoger» | «sala» | «entrega»
  deliveryMode?: string | null; // «basico» | «expres»
  whenLabel: string; // «Lo antes posible» / «Recoger a las 18:30» / «Listo hacia las 18:45»
  lines: OrderTicketLine[];
  // Los productos de Mariachi Market del pedido (fusión), en su
  // propio bloque de la comanda. Opcional y vacío en los pedidos
  // de siempre.
  marketLines?: { count: number; dish: string }[];
  note?: string | null; // Notas de la entrega, si las hay
  totalLabel?: string | null; // «Total $25.50 · Pagado en línea»
  dateLabel: string; // Fecha y hora del ticket ya formateadas
}

export function buildOrderTicket(
  data: OrderTicketData,
  strings: OrderTicketStrings,
  width: PaperWidth,
): Uint8Array {
  const t = new TicketBuilder(paperColumns(width));
  const fulfillmentLabel =
    data.fulfillment === "sala"
      ? strings.eatHere
      : data.fulfillment === "entrega"
        ? data.deliveryMode === "expres"
          ? strings.deliveryExpress
          : strings.deliveryBasic
        : strings.takeaway;
  t.init();
  t.align(1).bold(true).line(strings.brand).bold(false);
  t.wrapped(data.branch);
  t.rule("=");
  // El código EN GRANDE: es lo que la cocina y el cliente cruzan
  // de un vistazo (y lo que sale en la pantalla «Ahora sirviendo»).
  t.size(2, 2).bold(true).line(data.code).bold(false).size(1, 1);
  t.bold(true).line(fulfillmentLabel.toUpperCase()).bold(false);
  t.wrapped(data.whenLabel);
  t.rule("=");
  t.align(0);
  for (const line of data.lines) {
    t.bold(true).wrapped(`${line.count} x ${line.dish}`).bold(false);
    for (const removal of line.removals) {
      t.bold(true).wrapped(`*** ${removal.toUpperCase()} ***`, "  ").bold(false);
    }
    for (const [field, value] of line.details) {
      t.wrapped(`${field}: ${value}`, "  ");
    }
  }
  if (data.marketLines && data.marketLines.length > 0) {
    t.rule();
    t.bold(true).line(strings.marketTitle ?? "MARIACHI MARKET").bold(false);
    for (const line of data.marketLines) {
      t.bold(true).wrapped(`${line.count} x ${line.dish}`).bold(false);
    }
  }
  if (data.note && data.note.trim() !== "") {
    t.rule();
    t.bold(true).line(strings.noteLabel).bold(false);
    t.bold(true).wrapped(data.note.trim()).bold(false);
  }
  if (data.totalLabel) {
    t.rule();
    t.bold(true).wrapped(data.totalLabel).bold(false);
  }
  t.rule("=");
  t.align(1).line(data.dateLabel);
  t.feed(3).cut();
  return t.build();
}

export interface TestTicketStrings {
  brand: string;
  title: string; // «IMPRESIÓN DE PRUEBA»
  okLine: string; // «Si lees esto completo, la impresora quedó lista.»
  sizesLabel: string; // «Tamaños: normal, negrita y grande»
  accentsLabel: string; // Muestra de acentos para verificar la codificación
  sampleCode: string; // Un código de ejemplo al tamaño real
}

export function buildTestTicket(
  branch: string,
  dateLabel: string,
  strings: TestTicketStrings,
  width: PaperWidth,
): Uint8Array {
  const t = new TicketBuilder(paperColumns(width));
  t.init();
  t.align(1).bold(true).line(strings.brand).bold(false);
  t.wrapped(branch);
  t.rule("=");
  t.size(2, 2).bold(true).line(strings.sampleCode).bold(false).size(1, 1);
  t.bold(true).wrapped(strings.title.toUpperCase()).bold(false);
  t.line();
  t.align(0);
  t.wrapped(strings.okLine);
  t.line();
  t.wrapped(strings.sizesLabel);
  t.line("Normal");
  t.bold(true).line("Negrita").bold(false);
  t.size(2, 1).line("Grande").size(1, 1);
  t.line();
  t.wrapped(strings.accentsLabel);
  t.rule("=");
  t.align(1).line(dateLabel);
  t.feed(3).cut();
  return t.build();
}

// ---------- Ajustes guardados en ESTE aparato ----------

const LS_AUTOPRINT = "mariachi.printer.autoPrint";
const LS_WIDTH = "mariachi.printer.width";
const LS_PRINTED_IDS = "mariachi.printer.printedIds.v1";
const LS_CHARACTERISTIC = "mariachi.printer.characteristic";
const PRINTED_IDS_CAP = 400;

function lsGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function lsSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Sin almacenamiento: el ajuste vive solo en esta sesión.
  }
}

export function loadAutoPrint(): boolean {
  return lsGet(LS_AUTOPRINT) !== "0";
}
export function saveAutoPrint(on: boolean): void {
  lsSet(LS_AUTOPRINT, on ? "1" : "0");
}
export function loadPaperWidth(): PaperWidth {
  return lsGet(LS_WIDTH) === "80" ? 80 : 58;
}
export function savePaperWidth(width: PaperWidth): void {
  lsSet(LS_WIDTH, String(width));
}
export function loadPrintedIds(): number[] {
  try {
    const parsed = JSON.parse(lsGet(LS_PRINTED_IDS) ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (value): value is number => typeof value === "number",
    );
  } catch {
    return [];
  }
}
export function savePrintedIds(ids: number[]): void {
  lsSet(LS_PRINTED_IDS, JSON.stringify(ids.slice(-PRINTED_IDS_CAP)));
}

interface RememberedCharacteristic {
  deviceId: string;
  serviceUuid: string;
  characteristicUuid: string;
}
function loadRememberedCharacteristic(): RememberedCharacteristic | null {
  try {
    const parsed = JSON.parse(
      lsGet(LS_CHARACTERISTIC) ?? "null",
    ) as RememberedCharacteristic | null;
    if (
      parsed &&
      typeof parsed.deviceId === "string" &&
      typeof parsed.serviceUuid === "string" &&
      typeof parsed.characteristicUuid === "string"
    ) {
      return parsed;
    }
  } catch {
    // Nada recordado: se descubre de nuevo al conectar.
  }
  return null;
}
function saveRememberedCharacteristic(value: RememberedCharacteristic): void {
  lsSet(LS_CHARACTERISTIC, JSON.stringify(value));
}

// ---------- Gestor de conexión ----------

export type PrinterStatus =
  | "unsupported"
  | "disconnected"
  | "connecting"
  | "connected";

export interface PrinterState {
  status: PrinterStatus;
  deviceName: string | null;
  // Último error de conexión o de impresión (mensaje del
  // navegador, tal cual): el panel lo muestra para diagnosticar.
  lastError: string | null;
}

const CHUNK_BYTES = 180;
const CHUNK_DELAY_MS = 15;

const sleepMs = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

class PrinterManager {
  private state: PrinterState = {
    status: bluetoothSupported() ? "disconnected" : "unsupported",
    deviceName: null,
    lastError: null,
  };
  private listeners = new Set<() => void>();
  private device: BleDeviceLike | null = null;
  private characteristic: BleCharacteristicLike | null = null;
  private printing = false;
  private readonly onDisconnected = () => {
    this.characteristic = null;
    this.device = null;
    this.setState({
      status: bluetoothSupported() ? "disconnected" : "unsupported",
      deviceName: null,
      lastError: this.state.lastError,
    });
  };

  getSnapshot = (): PrinterState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private setState(next: PrinterState): void {
    this.state = next;
    for (const listener of this.listeners) listener();
  }

  private async attach(device: BleDeviceLike): Promise<void> {
    if (!device.gatt) throw new Error("El aparato no ofrece conexión GATT.");
    device.addEventListener("gattserverdisconnected", this.onDisconnected);
    const server = device.gatt.connected
      ? device.gatt
      : await device.gatt.connect();
    const remembered = loadRememberedCharacteristic();
    const services = await server.getPrimaryServices();
    let fallback: {
      service: BleServiceLike;
      characteristic: BleCharacteristicLike;
    } | null = null;
    for (const service of services) {
      let characteristics: BleCharacteristicLike[] = [];
      try {
        characteristics = await service.getCharacteristics();
      } catch {
        continue;
      }
      for (const characteristic of characteristics) {
        const writable =
          characteristic.properties.write ||
          characteristic.properties.writeWithoutResponse;
        if (!writable) continue;
        const candidate = { service, characteristic };
        if (
          remembered &&
          remembered.deviceId === device.id &&
          remembered.serviceUuid === service.uuid &&
          remembered.characteristicUuid === characteristic.uuid
        ) {
          fallback = candidate;
          break;
        }
        fallback ??= candidate;
      }
      if (
        fallback &&
        remembered &&
        remembered.deviceId === device.id &&
        fallback.service.uuid === remembered.serviceUuid &&
        fallback.characteristic.uuid === remembered.characteristicUuid
      ) {
        break;
      }
    }
    if (!fallback) {
      throw new Error(
        "La impresora no ofreció ningún canal de escritura conocido.",
      );
    }
    this.device = device;
    this.characteristic = fallback.characteristic;
    saveRememberedCharacteristic({
      deviceId: device.id,
      serviceUuid: fallback.service.uuid,
      characteristicUuid: fallback.characteristic.uuid,
    });
    this.setState({
      status: "connected",
      deviceName: device.name ?? null,
      lastError: null,
    });
  }

  // El selector del navegador: búsqueda amplia (todos los
  // aparatos) con los servicios de impresora como opcionales.
  async connect(): Promise<void> {
    const bluetooth = getBluetooth();
    if (!bluetooth) {
      this.setState({
        status: "unsupported",
        deviceName: null,
        lastError: null,
      });
      return;
    }
    this.setState({
      status: "connecting",
      deviceName: null,
      lastError: null,
    });
    try {
      const device = await bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: PRINTER_SERVICE_UUIDS,
      });
      await this.attach(device);
    } catch (error) {
      this.setState({
        status: "disconnected",
        deviceName: null,
        lastError:
          error instanceof Error ? error.message : String(error),
      });
      throw error;
    }
  }

  // Reconexión al abrir Cocina: si el navegador ya concedió un
  // aparato antes (getDevices), se intenta conectar sin pedir
  // nada. Silencioso si no hay aparato o si falla.
  async tryReconnect(): Promise<boolean> {
    const bluetooth = getBluetooth();
    if (!bluetooth || !bluetooth.getDevices) return false;
    if (this.state.status === "connected" || this.state.status === "connecting") {
      return this.state.status === "connected";
    }
    try {
      const devices = await bluetooth.getDevices();
      const remembered = loadRememberedCharacteristic();
      const device =
        devices.find((entry) => entry.id === remembered?.deviceId) ??
        devices[0];
      if (!device) return false;
      await this.attach(device);
      return true;
    } catch {
      return false;
    }
  }

  disconnect(): void {
    try {
      this.device?.gatt?.disconnect();
    } catch {
      // Ya estaba desconectada: el estado se limpia igual abajo.
    }
    this.onDisconnected();
  }

  get connected(): boolean {
    return this.state.status === "connected" && this.characteristic != null;
  }

  // Escribe los bytes en trozos de ≤180 bytes (seguridad de MTU)
  // con una pausa corta entre trozos. Serializa las impresiones:
  // si una comanda está saliendo, la siguiente espera su turno en
  // vez de mezclar bytes en el mismo canal.
  async print(bytes: Uint8Array): Promise<void> {
    while (this.printing) await sleepMs(30);
    const characteristic = this.characteristic;
    if (!characteristic || this.state.status !== "connected") {
      throw new Error("La impresora no está conectada.");
    }
    this.printing = true;
    try {
      const useWithoutResponse =
        !!characteristic.properties.writeWithoutResponse &&
        typeof characteristic.writeValueWithoutResponse === "function";
      for (
        let offset = 0;
        offset < bytes.length;
        offset += CHUNK_BYTES
      ) {
        const chunk = bytes.slice(offset, offset + CHUNK_BYTES);
        if (useWithoutResponse) {
          await characteristic.writeValueWithoutResponse!(chunk);
        } else {
          await characteristic.writeValue(chunk);
        }
        if (offset + CHUNK_BYTES < bytes.length) {
          await sleepMs(CHUNK_DELAY_MS);
        }
      }
    } catch (error) {
      this.setState({
        ...this.state,
        lastError: error instanceof Error ? error.message : String(error),
      });
      throw error;
    } finally {
      this.printing = false;
    }
  }
}

export const printerManager = new PrinterManager();

export function usePrinterState(): PrinterState {
  return useSyncExternalStore(
    printerManager.subscribe,
    printerManager.getSnapshot,
    printerManager.getSnapshot,
  );
}
