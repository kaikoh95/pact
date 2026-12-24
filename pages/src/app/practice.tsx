// Try a room: a circle named Practice with made-up people on this Mac. Nothing leaves the Mac and nothing real is bought.
import { send } from "../line.ts"
import { Act } from "../look/button.tsx"
import { go } from "./router.tsx"

export function TryRoom() {
  return (
    <div className="try-room">
      <Act onPress={async () => go(`/room/${(await send("tryRoom", {})).room}`)}>Try a room</Act>
      <p className="note">With made-up friends on this Mac. Nothing leaves it, and nothing real is bought.</p>
    </div>
  )
}
