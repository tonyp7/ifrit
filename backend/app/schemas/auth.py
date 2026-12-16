from pydantic import BaseModel, Field

from app.schemas.user import PASSWORD_MAX_LENGTH

# Well above the longest identity that can be stored: the address is trimmed and
# Unicode-normalized before it is compared, so what a valid user sends can be longer
# than what is stored.
LOGIN_EMAIL_MAX_LENGTH = 1024


class LoginRequest(BaseModel):
    email: str = Field(max_length=LOGIN_EMAIL_MAX_LENGTH)
    password: str = Field(max_length=PASSWORD_MAX_LENGTH)
