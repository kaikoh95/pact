// This address was the portal's own before the landing page had it. What still arrives here for the portal goes on to
// /portal/: an old link with its code after "#", a Home Screen copy that opens at "/", and a sign-in coming back,
// which the server already sends on. Nothing is read but the address, and nothing is kept.
;(() => {
  const query = new URLSearchParams(location.search)
  const signIn = (query.has("code") && query.has("state")) || query.has("error")
  const old = /^#(pair|join|mac|code)=/.test(location.hash)
  const copy = matchMedia("(display-mode: standalone)").matches
  if (signIn || old || copy) location.replace("/portal/" + (signIn ? location.search : "") + location.hash)
})()
