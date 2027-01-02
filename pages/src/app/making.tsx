export function Making({ share }: { share?: number | undefined }) {
  return (
    <div className="making" role="status">
      <p>{share === undefined ? "Your video is made when the call ends." : "Making your video"}</p>
      {share !== undefined && <progress aria-label="Making your video" max={1} value={share || undefined} />}
    </div>
  )
}
