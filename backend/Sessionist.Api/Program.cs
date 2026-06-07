// Sessionist Team backend (P2 — PRD §9.7 / §13.9 / §13.10).
// Minimal API surface. Zero-knowledge: the server stores ciphertext only and
// never receives plaintext session data, master keys, or team keys.
// Every endpoint is a stub (501) until the Team phase begins.

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

app.MapGet("/health", () => Results.Ok(new { ok = true }));

// --- Auth (Google OAuth + email magic link; short-lived JWT) ---------------
app.MapPost("/auth/google", () => NotImplemented("auth/google"));
app.MapPost("/auth/magic-link", () => NotImplemented("auth/magic-link"));
app.MapPost("/auth/refresh", () => NotImplemented("auth/refresh"));

// --- Zero-knowledge sync (ciphertext blobs only) ---------------------------
app.MapGet("/sync/profiles", () => NotImplemented("sync/profiles:list"));
app.MapPut("/sync/profiles", () => NotImplemented("sync/profiles:push"));

// --- Shared vaults + roles -------------------------------------------------
app.MapGet("/vaults", () => NotImplemented("vaults:list"));
app.MapPost("/vaults", () => NotImplemented("vaults:create"));
app.MapPost("/vaults/{id}/invite", (string id) => NotImplemented($"vaults/{id}/invite"));
app.MapPost("/vaults/{id}/rotate-key", (string id) => NotImplemented($"vaults/{id}/rotate-key"));

// --- Audit log (events + object IDs, never plaintext session contents) ------
app.MapGet("/vaults/{id}/audit", (string id) => NotImplemented($"vaults/{id}/audit"));

// --- Stripe Billing (seat-based) -------------------------------------------
app.MapPost("/billing/checkout", () => NotImplemented("billing/checkout"));
app.MapPost("/billing/webhook", () => NotImplemented("billing/webhook"));

app.Run();

static IResult NotImplemented(string endpoint) =>
    Results.Json(new { error = "not_implemented", endpoint }, statusCode: 501);

// Test seam: makes Program visible to WebApplicationFactory<Program> in the test project.
public partial class Program { }
