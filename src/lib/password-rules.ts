/**
 * Laravel's validation for passwords (LguAuthController): Password::min(10)->letters()->mixedCase()->numbers(),
 * with the same messages, so the Supabase forms reject what the Laravel app rejected.
 * Each function returns the first error message, or null when the input is valid.
 */

/** Rules for a new password: at least 10 characters with upper- and lowercase letters and a number. */
export function newPasswordError(password: string): string | null {
  if (password === "") {
    return "The password field is required.";
  }
  if (password.length < 10) {
    return "The password field must be at least 10 characters.";
  }
  if (!/\p{L}/u.test(password)) {
    return "The password field must contain at least one letter.";
  }
  if (!/\p{Lu}/u.test(password) || !/\p{Ll}/u.test(password)) {
    return "The password field must contain at least one uppercase and one lowercase letter.";
  }
  if (!/\p{N}/u.test(password)) {
    return "The password field must contain at least one number.";
  }

  return null;
}

/** POST /api/lgu/password: current_password, password (confirmed, different from the current one). */
export function changePasswordError(current: string, password: string, confirmation: string): string | null {
  if (current === "") {
    return "The current password field is required.";
  }
  if (password === "") {
    return "The password field is required.";
  }
  if (password !== confirmation) {
    return "The password field confirmation does not match.";
  }
  if (password === current) {
    return "The password field and current password must be different.";
  }

  return newPasswordError(password);
}

/** POST /api/lgu/login: email and password are required, and the email must look like one. */
export function signInError(email: string, password: string): string | null {
  if (email.trim() === "") {
    return "The email field is required.";
  }
  if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
    return "The email field must be a valid email address.";
  }
  if (password === "") {
    return "The password field is required.";
  }

  return null;
}

/** Sign-up: a name, a valid email and a password that meets the new-password rules. */
export function signUpError(name: string, email: string, password: string): string | null {
  if (name.trim() === "") {
    return "The name field is required.";
  }
  if (name.trim().length > 255) {
    return "The name field must not be greater than 255 characters.";
  }

  return signInError(email, password) ?? newPasswordError(password);
}
