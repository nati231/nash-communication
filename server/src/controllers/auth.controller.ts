import type { Response } from "express";

import {
  AuthError,
  registerUser,
  loginUser,
} from "../services/auth.service.js";

import {
  getUserById,
} from "../services/user.service.js";

import type {
  AuthenticatedRequest,
} from "../middleware/auth.middleware.js";

import {
  checkLoginInput,
  checkRegisterInput,
} from "../validation/auth.js";

export async function register(
  req: AuthenticatedRequest,
  res: Response,
) {
  try {
    const check = checkRegisterInput(req.body);

    if (!check.ok) {
      return res.status(check.status).json({
        success: false,
        message: check.message,
      });
    }

    const user = await registerUser(check.value);

    return res.status(201).json({
      success: true,
      message: "Account created successfully",
      user,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return res.status(error.status).json({
        success: false,
        message: error.message,
      });
    }

    // Anything else is unexpected: keep the details on the server.
    console.error("Registration failed:", error);

    return res.status(500).json({
      success: false,
      message: "Could not create the account. Please try again.",
    });
  }
}

export async function login(
  req: AuthenticatedRequest,
  res: Response,
) {
  try {
    const check = checkLoginInput(req.body);

    if (!check.ok) {
      return res.status(check.status).json({
        success: false,
        message: check.message,
      });
    }

    const result = await loginUser(check.value);

    return res.status(200).json({
      success: true,
      message: "Login successful",
      ...result,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return res.status(error.status).json({
        success: false,
        message: error.message,
      });
    }

    // Anything else is unexpected: keep the details on the server.
    console.error("Login failed:", error);

    return res.status(500).json({
      success: false,
      message: "Login failed. Please try again.",
    });
  }
}

export async function me(
  req: AuthenticatedRequest,
  res: Response,
) {
  try {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const user = await getUserById(req.user.userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    return res.status(200).json({
      success: true,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        avatarUrl: user.avatarUrl,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
    });
  } catch {
    return res.status(500).json({
      success: false,
      message: "Failed to get current user",
    });
  }
}