In loyalty-card, let staff undo a wrong stamp. Read src/core/service.ts, src/core/memory.ts and src/server/mongo.ts first and follow the same pattern.

Rules:
- Only the last thing that happened on a card can be undone, only if it was a stamp, only within 5 minutes, and only by the person who added it.
- A free coffee can't be undone.
- Keep the original stamp in the history and add an undo record beside it.
- Sending the same undo twice removes one stamp, not two. Two different undos at the same moment also remove only one.
- Staff of another shop get the same answer as for a card that doesn't exist.

Write the tests first, for the memory store and for MongoDB, and run them to see them fail. Then write the code. Don't change sign-in and don't add packages. If a rule here conflicts with the current code, tell me before you change either.
