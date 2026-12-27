# Theme and language across sign-out

## Application Overview

Status: checked against the running app.

Desktop and phone. `@smoke @phone`.
Seed: `e2e/tests/seed.spec.ts`. Tests in `e2e/tests/appearance/`.

Preconditions: signed out; locale en-US; light color scheme; a new consultant account.

Reading theme and language: the theme is the `dark` class on the root element and the language is its `lang` attribute. Read both with `expect.poll` around `page.evaluate` on `document.documentElement` (no selector needed). Profile menu labels are the same on desktop and phone.

## Test Scenarios

### 1. Appearance

**Seed:** `e2e/tests/seed.spec.ts`

#### 1.1. Theme follows the user and language stays in the browser

**File:** `e2e/tests/appearance/theme-and-language.spec.ts`

**Steps:**

1. Open `/`. Fill textbox "Email" and textbox "Password"; click button "Sign in". - expect: Radio "Month" is visible - expect: `lang` is `en`; no `dark` class
2. Click button "Profile", then menuitem "Dark Mode". - expect: Menu "Dark Mode" has menuitemradio "Light", "Dark" and "System" - expect: "System" is checked
3. Click menuitemradio "Dark" and wait for the `PATCH /api/users/me/theme-preference` response. - expect: The response is 200 - expect: The root element has the `dark` class without a reload
4. Click button "Profile", then menuitem "Languages". - expect: Menuitemradio "English" (checked), "Français" and "简体中文"
5. Set a marker on `window`, then click menuitemradio "Français". - expect: Link "CRA", button "Profil", radios "Semaine" and "Mois" are shown - expect: `lang` is `fr` - expect: The marker is still set (no reload) and the theme is still dark
6. Click button "Profil", then menuitem "Se déconnecter". - expect: Address `/login`, button "Se connecter", textboxes "Adresse e-mail" and "Mot de passe" - expect: The sign-in screen is in French (`lang` is `fr`) and light
7. Fill textbox "Adresse e-mail" and textbox "Mot de passe"; click button "Se connecter". - expect: Radio "Semaine" is visible - expect: The interface is French and the theme is dark
8. In a new browser context (no cookies or storage, locale en-US, light color scheme), open `/` and sign in as the same account with the English labels. - expect: Radio "Month" is visible - expect: The theme is dark (it follows the user) - expect: The interface is English and `lang` is `en` (the language stays in the first browser)
