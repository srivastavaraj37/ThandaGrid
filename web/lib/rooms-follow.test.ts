import { expect, it } from "vitest";
import { roomToFollow } from "../../family-app/src/lib/rooms";
import type { Device } from "../../family-app/src/lib/types";

const d = (id: string, room: string, puckRoom?: number) => ({ id, room, name: "ThandaPuck", online: true, firmwareVersion: "", ...(puckRoom ? { puckId: "p1", puckRoom } : {}) }) as Device;
const list = [d("p1~r1", "Bedroom", 1), d("p1", "Hall"), d("other", "Office")];

it("a browser shows the room the puck is in, unless a room was picked in it", () => {
  expect(roomToFollow(list, list[1], 1, false)).toBe("p1~r1");
  expect(roomToFollow(list, list[0], 0, false)).toBe("p1");
  expect(roomToFollow(list, list[1], 0, false)).toBeNull();
  expect(roomToFollow(list, list[1], 1, true)).toBeNull();
  expect(roomToFollow(list, list[1], 5, false)).toBeNull(); // a room this account does not know
});
