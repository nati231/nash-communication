import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  boardAddProblem,
  cleanBoardItem,
  cleanPoints,
  strokeExtendProblem,
  type BoardItem,
  type BoardState,
} from "./whiteboard.js";

const FULL = "The board is full. Clear it to keep drawing.";
const TOO_MUCH = "The board has too much on it. Clear it to keep drawing.";
const DUPLICATE = "That drawing already exists.";
const TOO_LONG = "That stroke is too long. Lift the pen and start a new one.";

function points(count: number) {
  return Array.from({ length: count }, () => ({ x: 0.5, y: 0.5 }));
}

function drawing(overrides: Record<string, unknown> = {}) {
  return {
    id: "stroke-1",
    kind: "pen",
    color: "#112233",
    width: 5,
    points: [{ x: 0.1, y: 0.2 }],
    ...overrides,
  };
}

function boardItem(id: string, pointCount = 1): BoardItem {
  return {
    id,
    kind: "pen",
    color: "#000000",
    width: 1,
    points: points(pointCount),
    userId: "user-1",
  };
}

function board(itemCount: number, totalPoints = itemCount): BoardState {
  return {
    items: Array.from({ length: itemCount }, (_, index) =>
      boardItem(`item-${index}`),
    ),
    totalPoints,
  };
}

describe("cleanBoardItem: what is kept", () => {
  it("keeps only the known fields and uses the real user ID", () => {
    const result = cleanBoardItem(
      drawing({ userId: "attacker", extra: "junk", color: "#AABBCC" }),
      "real-user",
    );

    assert.deepEqual(result, {
      id: "stroke-1",
      kind: "pen",
      color: "#aabbcc",
      width: 5,
      points: [{ x: 0.1, y: 0.2 }],
      userId: "real-user",
    });
  });

  it("clamps coordinates to the board and rounds them", () => {
    const result = cleanBoardItem(
      drawing({
        points: [
          { x: 1.5, y: -3 },
          { x: 0.123456, y: 0.5 },
        ],
      }),
      "user-1",
    );

    assert.deepEqual(result?.points, [
      { x: 1, y: 0 },
      { x: 0.1235, y: 0.5 },
    ]);
  });

  it("does not keep text on items that are not text", () => {
    const result = cleanBoardItem(drawing({ text: "hello" }), "user-1");

    assert.ok(result);
    assert.equal("text" in result, false);
  });
});

describe("cleanBoardItem: what is refused", () => {
  it("refuses anything that is not an object", () => {
    for (const value of [undefined, null, "text", 42]) {
      assert.equal(cleanBoardItem(value, "user-1"), null);
    }
  });

  it("refuses ids that are not safe", () => {
    const bad: unknown[] = [
      "",
      "has space",
      "bad/char",
      "a".repeat(65),
      123,
      undefined,
    ];

    for (const id of bad) {
      assert.equal(cleanBoardItem(drawing({ id }), "user-1"), null);
    }

    assert.ok(cleanBoardItem(drawing({ id: "a".repeat(64) }), "user-1"));
    assert.ok(cleanBoardItem(drawing({ id: "ok_id-1" }), "user-1"));
  });

  it("refuses unknown kinds and accepts the known ones", () => {
    assert.equal(cleanBoardItem(drawing({ kind: "brush" }), "user-1"), null);
    assert.equal(cleanBoardItem(drawing({ kind: 5 }), "user-1"), null);

    assert.ok(cleanBoardItem(drawing({ kind: "pen" }), "user-1"));
    assert.ok(cleanBoardItem(drawing({ kind: "eraser" }), "user-1"));

    for (const kind of ["line", "rect", "ellipse"]) {
      assert.ok(cleanBoardItem(drawing({ kind, points: points(2) }), "user-1"));
    }

    assert.ok(
      cleanBoardItem(drawing({ kind: "text", text: "Hi" }), "user-1"),
    );
  });

  it("refuses colors that are not 6-digit hex", () => {
    const bad: unknown[] = [
      "red",
      "#fff",
      "#12345g",
      "112233",
      "#1122334",
      "",
      42,
      undefined,
    ];

    for (const color of bad) {
      assert.equal(cleanBoardItem(drawing({ color }), "user-1"), null);
    }
  });

  it("refuses widths that are not finite numbers", () => {
    for (const width of ["5", NaN, Infinity, -Infinity, null, undefined]) {
      assert.equal(cleanBoardItem(drawing({ width }), "user-1"), null);
    }
  });

  it("keeps widths inside their limits", () => {
    assert.equal(cleanBoardItem(drawing({ width: 0.1 }), "user-1")?.width, 1);
    assert.equal(cleanBoardItem(drawing({ width: 500 }), "user-1")?.width, 60);
    assert.equal(cleanBoardItem(drawing({ width: -4 }), "user-1")?.width, 1);

    const smallText = cleanBoardItem(
      drawing({ kind: "text", text: "Hi", width: 2 }),
      "user-1",
    );
    const bigText = cleanBoardItem(
      drawing({ kind: "text", text: "Hi", width: 500 }),
      "user-1",
    );

    assert.equal(smallText?.width, 8);
    assert.equal(bigText?.width, 120);
  });

  it("refuses points that are missing or not numbers", () => {
    const bad: unknown[] = [
      undefined,
      "points",
      [],
      [null],
      [{ x: "0.1", y: 0.2 }],
      [{ x: 0.1 }],
      [{ x: NaN, y: 0.2 }],
      [{ x: 0.1, y: Infinity }],
      [{ x: 0.1, y: 0.2 }, "bad"],
    ];

    for (const value of bad) {
      assert.equal(cleanBoardItem(drawing({ points: value }), "user-1"), null);
    }
  });

  it("allows up to 2000 points in a stroke and no more", () => {
    assert.ok(cleanBoardItem(drawing({ points: points(2000) }), "user-1"));
    assert.equal(
      cleanBoardItem(drawing({ points: points(2001) }), "user-1"),
      null,
    );
  });

  it("needs exactly two points for a shape and one for text", () => {
    for (const kind of ["line", "rect", "ellipse"]) {
      assert.equal(
        cleanBoardItem(drawing({ kind, points: points(1) }), "user-1"),
        null,
      );
      assert.equal(
        cleanBoardItem(drawing({ kind, points: points(3) }), "user-1"),
        null,
      );
    }

    assert.equal(
      cleanBoardItem(
        drawing({ kind: "text", text: "Hi", points: points(2) }),
        "user-1",
      ),
      null,
    );
  });
});

describe("cleanBoardItem: text", () => {
  function text(value: unknown) {
    return cleanBoardItem(
      drawing({ kind: "text", text: value }),
      "user-1",
    );
  }

  it("keeps normal text", () => {
    assert.equal(text("Hello board")?.text, "Hello board");
  });

  it("trims spaces", () => {
    assert.equal(text("  Hello  ")?.text, "Hello");
  });

  it("replaces control characters with spaces", () => {
    assert.equal(text("Hi\nthere")?.text, "Hi there");
    assert.equal(text("a\u0000b")?.text, "a b");
  });

  it("cuts text at 200 characters", () => {
    assert.equal(text("a".repeat(250))?.text, "a".repeat(200));
  });

  it("refuses missing, empty or blank text", () => {
    for (const value of [undefined, 42, "", "   ", "\n\t "]) {
      assert.equal(text(value), null);
    }
  });
});

describe("cleanPoints", () => {
  it("rounds and returns valid points", () => {
    assert.deepEqual(cleanPoints([{ x: 0.123456, y: 2 }], 200), [
      { x: 0.1235, y: 1 },
    ]);
  });

  it("refuses empty lists, non-lists and bad entries", () => {
    assert.equal(cleanPoints([], 200), null);
    assert.equal(cleanPoints("points", 200), null);
    assert.equal(cleanPoints([{ x: 0.1, y: 0.2 }, null], 200), null);
  });

  it("allows up to the limit and no more", () => {
    assert.ok(cleanPoints(points(200), 200));
    assert.equal(cleanPoints(points(201), 200), null);
  });
});

describe("boardAddProblem", () => {
  it("lets a new item onto the board", () => {
    assert.equal(boardAddProblem(board(10), boardItem("new")), null);
  });

  it("holds at most 500 items", () => {
    assert.equal(boardAddProblem(board(499), boardItem("new")), null);
    assert.equal(boardAddProblem(board(500), boardItem("new")), FULL);
  });

  it("holds at most 60,000 points", () => {
    assert.equal(
      boardAddProblem(board(10, 59999), boardItem("new", 1)),
      null,
    );
    assert.equal(
      boardAddProblem(board(10, 59999), boardItem("new", 2)),
      TOO_MUCH,
    );
  });

  it("refuses an item whose id is already on the board", () => {
    assert.equal(boardAddProblem(board(3), boardItem("item-1")), DUPLICATE);
  });

  it("reports a full board before a duplicate", () => {
    assert.equal(boardAddProblem(board(500), boardItem("item-1")), FULL);
  });
});

describe("strokeExtendProblem", () => {
  it("lets a stroke grow up to 2000 points", () => {
    const target = boardItem("long", 1995);

    assert.equal(strokeExtendProblem(board(1), target, 5), null);
    assert.equal(strokeExtendProblem(board(1), target, 6), TOO_LONG);
  });

  it("stops a stroke when the whole board has too many points", () => {
    const target = boardItem("short", 1);

    assert.equal(strokeExtendProblem(board(1, 59998), target, 2), null);
    assert.equal(strokeExtendProblem(board(1, 59999), target, 2), TOO_LONG);
  });
});