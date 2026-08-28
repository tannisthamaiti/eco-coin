export class ApiError extends Error {
  public statusCode: number;
  public success: boolean;

  constructor(
    statusCode: number,
    message: string = "Something went wrong",
  ) {
    super(message);
    this.statusCode = statusCode;
    this.success = false;
  }
}

export class ApiResponse<T = any> {
  public statusCode: number;
  public data: T;
  public message: string;
  public success: boolean;

  constructor(statusCode: number, data: T, message: string = "Success") {
    this.statusCode = statusCode;
    this.data = data;
    this.message = message;
    this.success = statusCode < 400;
  }
}
