// The questions of open rooms that wait for their own answer, for Now, the line at the top and the layer.
import type { GroupQuestion, Room } from "../../../service/src/contract.ts"
import { useViews } from "../line.ts"
import { wantsAnswer } from "../look/group.tsx"
import { useCircles } from "./circles.tsx"

export function useGroupAsks(): { room: Room; step: GroupQuestion }[] {
  const circles = useCircles()
  const names = circles?.flatMap((circle) => circle.rooms.filter((room) => room.state === "in").map((room) => `room/${room.id}` as const)) ?? []
  return useViews(names).flatMap((room) => (room ? room.steps.filter((step) => wantsAnswer(step, room)).map((step) => ({ room, step })) : []))
}
