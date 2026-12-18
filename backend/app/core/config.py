import json
from typing import Annotated
from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

class Settings(BaseSettings):
    app_name: str = 'RosterFlow API'
    environment: str = 'development'
    database_url: str = 'mysql+pymysql://rosterflow_user:change_me_local@127.0.0.1:3306/rosterflow'
    cors_origins: Annotated[list[str], NoDecode] = ['http://localhost:5173']
    secret_key: str = 'development-only-change-this-secret-before-deployment'
    access_token_minutes: int = 480

    @field_validator('cors_origins', mode='before')
    @classmethod
    def parse_cors_origins(cls, value):
        if isinstance(value, str):
            raw = value.strip()
            if raw.startswith('['):
                return json.loads(raw)
            return [origin.strip() for origin in raw.split(',') if origin.strip()]
        return value

    @model_validator(mode='after')
    def validate_production_secret(self):
        if self.environment.lower() in {'production', 'prod'} and (
            len(self.secret_key) < 32 or self.secret_key == 'development-only-change-this-secret-before-deployment'
        ):
            raise ValueError('Set SECRET_KEY to a unique random value of at least 32 characters in production.')
        return self

    model_config = SettingsConfigDict(env_file='.env', extra='ignore')

settings = Settings()
