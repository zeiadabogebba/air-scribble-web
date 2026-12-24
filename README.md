# Air Scribble (web version)

Draw-and-guess party game where the artist draws in the air with a webcam. MIU HCI project, Team 11.

```bash
npm install
npm start
```

Open `http://localhost:3000`. Hand tracking runs in the browser with MediaPipe, so players install nothing.
Browsers only allow the camera on `https` or `localhost`.

One player can use **Practice alone**. A real game needs at least two.
Rooms live in the server's memory, so run a single server instance.
