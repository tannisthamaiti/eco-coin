# Eco-Coin Development Instructions

This document must be read and strictly adhered to before any process execution.

## General
- **Ponytail Workflow**: Always use the `/ponytail` skill. Be a lazy senior developer—write the absolute minimum, most efficient, and maintainable code. Do not over-engineer. (YAGNI).
- **Process**: We will build the backend and mobile frontend simultaneously, bit by bit.

## Backend Development (Node + Express + TS)
1. **Architecture & Principles**: Strictly follow SOLID principles and use a class-based Object-Oriented coding style (Controllers, Services, Repositories).
2. **Code Quality**: Write minimal, highly debuggable, and well-commented code. 
3. **API Documentation**: Every time a new route is created, document it immediately using Swagger via YAML.
4. **Shared Types & Schema Validation**:
   - Keep all shared types, interfaces, and DTOs in the `packages/shared` workspace. This is the core reason for our monorepo structure.
   - We will use **Zod** in `packages/shared` for all schema validations so it works seamlessly across both frontend and backend.
   - When validations fail on the backend, ensure that valid, user-friendly error messages (defined in the Zod schemas) are sent to the client, rather than raw developer error messages or stack traces.
5. **Standardized Responses**:
   - Create and strictly use `ApiResponseHandler` and `ApiErrorHandler` to wrap every API response from the backend.
   - Create an `ApiRequest` format/interface which the frontend must strictly follow for predictable coding.
6. **Multi-Platform Support (Web vs Mobile)**:
   - The backend must seamlessly handle requests from both Mobile and Web clients.
   - Understand that Web relies easily on cookies, while Mobile operates differently. This context switching should primarily be handled in the Auth module.
   - If needed, build a middleware to mold the incoming/outgoing information to be compatible for the specific client (Mobile vs. Web) based on who made the request.
   - *Note*: When using Postman for testing, treat it as resembling a Web request.

## Mobile Frontend Development (Expo React Native)
1. **UI & Design Skills**: Always use the `/frontend-design` and `/shadcn` skills to create deliberate, distinctive, and modular UI components.
2. **Extreme Modularity**:
   - Code must be highly modular. Break everything into small components.
   - Continually revisit the `components/ui` folder. Reuse and extend existing components rather than building from scratch, ensuring strict visual uniformity.
3. **Stylesheets**:
   - Break stylesheets into small, atomic components.
   - Style changes, color adaptations, and text overflow handling must be elegantly taken care of within these granular components.
4. **Clean Page Files**:
   - A page `.tsx` file has one purpose: combining and arranging pre-built components nicely. 
   - **Do not** write UI components directly inside a page file.
   - **Do not** pollute UI code with long JSON data or long text strings. Move constants and mock data to separate files.
5. **Data Fetching**:
   - Use a TanStack Query (React Query) store or its equivalent for the mobile application to handle data fetching, caching, and state management.
6. **Web Interface is Paused**: We are **not** developing the web interface right now. Ignore the Next.js web app; we will build it separately later.
