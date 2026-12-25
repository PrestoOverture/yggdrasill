# UI acceptance scenarios: confirming a changed coordinator

Same rules, demo and live setup as in `coordinator-start-failure/acceptance/scenarios.md`. To change the profile in place, edit it in Settings → Profiles, for example by adding a harmless environment variable, so that the coordinator keeps working.

1. L. Exchange one message, edit the coordinator's profile, then send another message. It is refused: the draft and its attached Board references are still there, and the text says in plain words that the profile changed since this project last used it.
2. L. Click "Confirm and send" twice quickly. The message appears once and is answered. The next message goes through without a question.
3. L. Edit the profile again and get the refusal. Change only the worker list in the settings and save. Send the message again: it is still refused.
4. L. After a refusal, open the settings and save without changing anything. The next message is still refused, and "Confirm and send" still works.
5. L. After a refusal, edit the draft before confirming. What is sent is the edited text.
6. L. After a refusal, reload the page and send again. It is refused in the same way, and nothing was sent in between.
7. L. Make a message wait with a wrong model, fix the model, then edit the profile before starting. The notice says that the configuration changed and offers "Confirm and start". One click delivers the waiting message once.
8. L. On the Board with an edited profile, click "Ask coordinator to configure". The refusal is next to the button with "Confirm and send". Confirm: one message in the conversation, and the Board stays where it was.
9. L. Let the coordinator ask a question, edit the profile, then answer it on the Board. The answer stays in the card with the reason and a way to confirm. Confirm: the answer is sent once and the question closes.
10. L. Switch to a different profile in the settings. The existing confirmation for another provider still appears there, and only there.
11. D. The refusal, its confirmation and a failed confirmation in English and Chinese, dark and light, at 1280×800 and 720×800. Nothing cut off, no English left in the Chinese texts.
12. D. Everything works from the keyboard. After confirming, the focus is back in the composer.
13. D+L. No secret, endpoint or environment value of the profile is visible anywhere in these steps, and the console shows no errors except Chrome's own entries for refused requests.

## Added after the first run

14. D+L. On the Board, double click an answer or "Allow once" on a card with another card below it, with 80, 300 and 500 ms between the clicks. Only the first card is answered; the second one is still open.
15. D. With a message waiting and a refused draft, only one button offers to confirm.
