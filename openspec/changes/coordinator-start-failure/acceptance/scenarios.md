# UI acceptance scenarios: a coordinator that can't start

Written before the web implementation was read. Run by a worker that did not write the code, in headless Chrome, as an impatient user: mouse and keyboard only, no API calls to get past a step. Report pass or fail for each step with a screenshot, and note anything confusing even if the step passes.

**Demo (D):** the built web app, in English and with `&lang=zh`, at 1280×800. The handoff lists how to reach each state.
**Live (L):** a server on a clone of `main` with `YGG_NO_FOLDER_PICKER=1`, a fresh data folder and its own port, and a small throwaway Git project. To make the coordinator fail, type a model name that doesn't exist in its settings.

## In the conversation

1. L. With the wrong model saved, send "Say hello in one word". Within a few seconds the conversation says that the coordinator isn't running, gives a readable reason and says that one message is waiting. The message itself doesn't look answered or lost.
2. L. Click "Try again" twice quickly with the model still wrong. The notice comes back once, with the same single waiting message, and there is no second copy of the message.
3. L. Send a second message. The notice counts two.
4. L. Open the agent settings from the notice, choose a working model, save and close. The conversation says that messages are waiting and offers to start. Click it: both messages are answered, each delivered once, and the notice is gone. Check with the History view that the agent got them once.
5. L. Reload the page and restart the server between steps 3 and 4 in a second round. The waiting count and the way to start are still there.
6. L. With a working coordinator, send a message and watch the start. No error or waiting notice flashes up on the way.
7. D. Quota error: the quota banner is as before, and offers "Try again" only while a message waits.
8. D. An error with nothing waiting shows the reason and the way to the settings, but no "Try again".
9. D. Stop: while the coordinator is starting with a message, click Stop. The message no longer counts as waiting.

## Header and Board

10. D+L. The header pill says the error in words, with the reason in its tooltip. Clicking it opens the agent settings.
11. L. On the Board with the wrong model, click "Ask coordinator to configure". The Board shows the same notice at the top of the rail, and the button says that the request is waiting, not only that it was sent. The Board stays where it was.
12. L. Fix the model and start from the Board. The notice goes, and the button shows the ordinary sent state.
13. D. The notice and "No decisions pending" don't contradict each other.

## Everywhere

14. D. Every state in Chinese, in dark and light, and at 720×800: no English left except the server's reason, nothing cut off or overlapping. A 500-character reason stays readable and doesn't push the conversation off the screen.
15. D. Every button in the notice works from the keyboard with a visible focus, and the focus never drops to the page body when the notice changes or goes.
16. D+L. The browser console shows no errors except Chrome's own entries for refused requests.

## Added after the first run

17. L. Give the coordinator a profile whose endpoint rejects every request, and send two messages. The notice shows the reason, counts both messages and offers "Try again". Restart the server: the count is still there and nothing was sent by itself. Correct the profile and start: both are answered once.
18. D+L. On the Board, start the coordinator from the notice. The rail says that it is starting, and the request button never reads "Sent" while its message waits.
