import { Request, Response } from "express";
import { authService } from "./auth.service.js";
import { LoginInput, SignupInput } from "./auth.validation.js";

export const authController = {
  async signup(req: Request, res: Response): Promise<void> {
    const user = await authService.signup(req.body as SignupInput);

    res.status(201).json({
      success: true,
      message: "User registered successfully",
      data: user,
    });
  },

  async login(req: Request, res: Response): Promise<void> {
    const result = await authService.login(req.body as LoginInput);

    res.status(200).json({
      success: true,
      message: "Login successful",
      data: result,
    });
  },
};
