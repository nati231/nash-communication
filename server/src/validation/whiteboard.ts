// Rules for the shared whiteboard. These are plain functions with no server or
// database code, so tests can run them directly.
//
// Positions are fractions of the board (0 to 1), so a drawing lines up on any
// screen size. Widths and text sizes are in "board units": the client scales
// them as if the board were 1000 units wide.

export type BoardKind = "pen" | "eraser" | "line" | "rect" | "ellipse" | "text";

export type BoardPoint = { x: number; y: number };

export type BoardItem = {
  id: string;
  kind: BoardKind;
  color: string;
  width: number;
  points: BoardPoint[];
  text?: string;
  userId: string;
};

export type BoardState = {
  items: BoardItem[];
  totalPoints: number;
};

export const MAX_BOARD_ITEMS = 500;
export const MAX_POINTS_PER_ITEM = 2000;
export const MAX_POINTS_PER_BATCH = 200;
export const MAX_TOTAL_POINTS = 60000;
export const MAX_BOARD_TEXT_LENGTH = 200;

const BOARD_KINDS = new Set<string>([
  "pen",
  "eraser",
  "line",
  "rect",
  "ellipse",
  "text",
]);

export const BOARD_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const BOARD_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function roundCoordinate(value: number) {
  return Math.round(clamp(value, 0, 1) * 10000) / 10000;
}

export function cleanPoint(value: unknown): BoardPoint | null {
  if (!isRecord(value)) return null;

  const { x, y } = value;

  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  ) {
    return null;
  }

  return { x: roundCoordinate(x), y: roundCoordinate(y) };
}

export function cleanPoints(value: unknown, max: number): BoardPoint[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > max) {
    return null;
  }

  const result: BoardPoint[] = [];

  for (const entry of value) {
    const point = cleanPoint(entry);
    if (!point) return null;
    result.push(point);
  }

  return result;
}

// Checks an item sent by a browser and returns a clean copy, or null if
// anything about it is wrong. The sender's real user ID is always used.
export function cleanBoardItem(value: unknown, userId: string): BoardItem | null {
  if (!isRecord(value)) return null;

  const { id, kind, color, width, points, text } = value;

  if (typeof id !== "string" || !BOARD_ID_PATTERN.test(id)) return null;
  if (typeof kind !== "string" || !BOARD_KINDS.has(kind)) return null;
  if (typeof color !== "string" || !BOARD_COLOR_PATTERN.test(color)) {
    return null;
  }
  if (typeof width !== "number" || !Number.isFinite(width)) return null;

  const boardKind = kind as BoardKind;
  const cleanedPoints = cleanPoints(points, MAX_POINTS_PER_ITEM);

  if (!cleanedPoints) return null;

  if (
    (boardKind === "line" ||
      boardKind === "rect" ||
      boardKind === "ellipse") &&
    cleanedPoints.length !== 2
  ) {
    return null;
  }

  if (boardKind === "text" && cleanedPoints.length !== 1) return null;

  const item: BoardItem = {
    id,
    kind: boardKind,
    color: color.toLowerCase(),
    width:
      boardKind === "text" ? clamp(width, 8, 120) : clamp(width, 1, 60),
    points: cleanedPoints,
    userId,
  };

  if (boardKind === "text") {
    if (typeof text !== "string") return null;

    const cleanedText = text
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .trim()
      .slice(0, MAX_BOARD_TEXT_LENGTH);

    if (!cleanedText) return null;

    item.text = cleanedText;
  }

  return item;
}

// Why a new item cannot be added to the board, or null if it can.
export function boardAddProblem(
  board: BoardState,
  item: BoardItem,
): string | null {
  if (board.items.length >= MAX_BOARD_ITEMS) {
    return "The board is full. Clear it to keep drawing.";
  }

  if (board.totalPoints + item.points.length > MAX_TOTAL_POINTS) {
    return "The board has too much on it. Clear it to keep drawing.";
  }

  if (board.items.some((existing) => existing.id === item.id)) {
    return "That drawing already exists.";
  }

  return null;
}

// Why more points cannot be added to a stroke, or null if they can.
export function strokeExtendProblem(
  board: BoardState,
  target: BoardItem,
  addedPoints: number,
): string | null {
  if (
    target.points.length + addedPoints > MAX_POINTS_PER_ITEM ||
    board.totalPoints + addedPoints > MAX_TOTAL_POINTS
  ) {
    return "That stroke is too long. Lift the pen and start a new one.";
  }

  return null;
}