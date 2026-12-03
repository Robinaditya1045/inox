package handler

// maxJSONBody caps a JSON request body. The decoder would otherwise buffer
// whatever arrives, and several of these routes (login, signup, password reset)
// take requests from anyone. A megabyte leaves ample room for the largest real
// payload, a playlist, while bounding what one request can make the server hold.
const maxJSONBody = 1 << 20
