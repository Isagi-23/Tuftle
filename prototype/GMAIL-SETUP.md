# Connect your real Gmail, read only

**TL;DR:** create a private Google project, add one line to `.env`, then sign in on Google's page. You do every step yourself. Tuftle can then search and read your mail, but not send, change or delete it. It has read only one real test email so far, so start with the small test in step 4.

## Before you decide

- **Emails it opens go to your model provider.** With the `claude-plan` profile, that is Anthropic. They also stay in the conversation on this computer until you delete them
- **Do not use Gemini's free tier with email.** Google may use what you send there to improve its products
- **The filter for codes, password resets and sign-in links can miss some.** It looks for words, mostly in English
- **An email can try to give Tuftle orders.** In one live test it refused and warned you. That was one trick, tried once. After it reads email, web searches and web addresses you did not type need your yes
- **"Email" that Tuftle sends still goes to the pretend mail server.** Nothing reaches real people, and the approval card and chat say "practice only"

## 1. Create the Google project

Use the Google Account whose mail you want to read: a "Personal" project works only for the account that made it. If it is a work or school account, your organisation may block this.

1. Open [Google's Personal setup page](https://console.cloud.google.com/auth/overview/personal)
2. Choose to create a new project. **"Personal" is permanent for that project**, so do not pick one you use for something else
3. For the application type, choose **Desktop app**. Leave the AI agent box unticked; it is optional
4. Read and accept Google's terms if you agree, then continue
5. Google shows a **client ID** and **client secret**. Save both in your password manager. **The full secret is shown only once**

Do not paste them into a chat, including one with Claude.

## 2. Allow the project to use Gmail

1. Open the [Gmail API page](https://console.cloud.google.com/apis/library/gmail.googleapis.com)
2. Check that the project you just made is selected at the top
3. Click **Enable**. It can take a few minutes to work

## 3. Switch Gmail on in Tuftle

1. Open the file `.env` in this folder and add this line. It must say exactly `on`

   ```text
   PA_GMAIL=on
   ```

2. Stop Tuftle if it is running, then start it from this folder:

   ```bash
   npm run build
   ```

   ```bash
   npm start
   ```

3. Open the link it prints, then go to **Connections**
4. Enter the client ID and secret, then choose **Connect Gmail** and **Continue to Google**
5. **Before you sign in, check that the address bar says `accounts.google.com`**
6. Google should ask for one thing: to view your email messages and settings. If it asks for more, cancel
7. Allow it. The next page should say that Gmail is connected

The sign-in is kept in your Mac's Keychain, under "Tuftle Gmail". Your password never reaches Tuftle.

## 4. Try it small

1. Send yourself an email with the subject "Tuftle test" and a harmless sentence
2. In a new conversation, ask: *Find my email called "Tuftle test" and tell me what it says*
3. Look in **Activity**. You should see one or two searches and one email opened

If it does anything you did not expect, press **Stop** and disconnect.

## Stop using it

1. **Disconnect first, while Gmail is still switched on:** Connections, then **Disconnect**. This cancels the access at Google and deletes the sign-in from the Keychain
2. Choose **Delete the email text** if you want the saved emails gone. Tuftle's own replies, files and notes stay, and what the model provider received cannot be taken back
3. Remove the `PA_GMAIL=on` line and restart

If Tuftle will not start, remove its access at [myaccount.google.com/linkedapps](https://myaccount.google.com/linkedapps). To end everything, also delete the Google project.

## If something goes wrong

| What you see | What to do |
|---|---|
| "Gmail is switched off" | Check the line in `.env`, then restart |
| `client_user_mismatch` | Sign in with the account that made the project |
| `redirect_uri_mismatch` | The client is probably not a **Desktop app**. Make one that is |
| "Google did not accept the sign-in" | Check the client ID and secret for missing characters |
| "Check that the Gmail API is enabled" | Do step 2, wait a few minutes, then connect again |
| "needs connecting again" | Google ended the access, for example after a password change or six months without use. Connect again |

## What is not checked

- **It has been used once with a real account**, on 2026-12-27: sign-in worked, and one test email was found and read. Disconnecting has only been tried with a pretend Google
- **The filter for codes and password resets has not been tried on a real mailbox**
- Google may change its screens. These steps follow its help pages as read on 2026-12-27: [setup](https://support.google.com/cloud/answer/15544987), [who can use the project](https://support.google.com/cloud/answer/15549945), [clients](https://support.google.com/cloud/answer/15549257), [removing access](https://support.google.com/accounts/answer/13533235)
