# ============================================================
# AWS Infrastructure — Mobile EMR Platform
# This file defines all the cloud infrastructure.
# Run: terraform init → terraform plan → terraform apply
#
# IMPORTANT: Before running this:
# 1. Create an AWS account at aws.amazon.com
# 2. Sign the HIPAA BAA in AWS Artifact (Console → Artifact → Agreements)
# 3. Install Terraform: brew install terraform (Mac) or terraform.io
# 4. Configure AWS credentials: aws configure
# ============================================================

terraform {
  required_version = ">= 1.8.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.50"
    }
  }

  # Store Terraform state in S3 so the team can collaborate
  # Uncomment after creating the S3 bucket manually first:
  # backend "s3" {
  #   bucket = "your-company-terraform-state"
  #   key    = "mobile-emr/terraform.tfstate"
  #   region = "us-east-1"
  #   encrypt = true
  # }
}

# ── Variables ─────────────────────────────────────────────────
variable "app_name" {
  description = "Application name used in resource naming"
  type        = string
  default     = "mobile-emr"
}

variable "environment" {
  description = "Deployment environment (development, staging, production)"
  type        = string
  default     = "production"
}

variable "aws_region" {
  description = "AWS region (choose one close to your users)"
  type        = string
  default     = "us-east-1"
}

variable "db_password" {
  description = "PostgreSQL database password (use a strong random password)"
  type        = string
  sensitive   = true # Won't be shown in terraform output
}

provider "aws" {
  region = var.aws_region
  default_tags {
    tags = {
      App         = var.app_name
      Environment = var.environment
      ManagedBy   = "terraform"
      HIPAA       = "true"
    }
  }
}

# ── KMS Customer Managed Key ──────────────────────────────────
# This key encrypts ALL patient data (PHI) at rest.
# Losing this key = losing access to all encrypted data.
# AWS KMS automatically backs this up.
resource "aws_kms_key" "phi_key" {
  description             = "${var.app_name} PHI encryption key"
  deletion_window_in_days = 30 # 30-day safety window before deletion
  enable_key_rotation     = true # Rotates annually (HIPAA best practice)

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "Enable IAM permissions"
        Effect    = "Allow"
        Principal = { AWS = "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root" }
        Action    = "kms:*"
        Resource  = "*"
      }
    ]
  })
}

resource "aws_kms_alias" "phi_key" {
  name          = "alias/${var.app_name}-phi-key"
  target_key_id = aws_kms_key.phi_key.key_id
}

data "aws_caller_identity" "current" {}

# ── VPC (Virtual Private Cloud) ───────────────────────────────
# Creates a private network in AWS. The database is in the private
# subnet (not accessible from the internet). Only the load balancer
# lives in the public subnet.
resource "aws_vpc" "main" {
  cidr_block           = "10.0.0.0/16"
  enable_dns_hostnames = true
  enable_dns_support   = true
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id
}

# Public subnets (load balancer lives here)
resource "aws_subnet" "public" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = "10.0.${count.index}.0/24"
  availability_zone = data.aws_availability_zones.available.names[count.index]
  map_public_ip_on_launch = true
}

# Private subnets (database + app servers live here, not internet-accessible)
resource "aws_subnet" "private" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = "10.0.${count.index + 10}.0/24"
  availability_zone = data.aws_availability_zones.available.names[count.index]
}

data "aws_availability_zones" "available" {
  state = "available"
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }
}

resource "aws_route_table_association" "public" {
  count          = 2
  subnet_id      = aws_subnet.public[count.index].id
  route_table_id = aws_route_table.public.id
}

# ── Security Groups ───────────────────────────────────────────
# Controls which network traffic is allowed in/out

# Database: only accessible from the API server
resource "aws_security_group" "db" {
  name        = "${var.app_name}-db-sg"
  description = "PostgreSQL database - only accessible from API"
  vpc_id      = aws_vpc.main.id

  ingress {
    from_port       = 5432
    to_port         = 5432
    protocol        = "tcp"
    security_groups = [aws_security_group.api.id]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

# API server: accepts HTTPS from load balancer
resource "aws_security_group" "api" {
  name        = "${var.app_name}-api-sg"
  description = "API server security group"
  vpc_id      = aws_vpc.main.id

  ingress {
    from_port       = 3001
    to_port         = 3001
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

# Load balancer: accepts HTTPS from internet
resource "aws_security_group" "alb" {
  name        = "${var.app_name}-alb-sg"
  description = "Application load balancer"
  vpc_id      = aws_vpc.main.id

  ingress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

# ── RDS PostgreSQL (HIPAA-compliant, encrypted) ───────────────
resource "aws_db_subnet_group" "main" {
  name       = "${var.app_name}-db-subnet-group"
  subnet_ids = aws_subnet.private[*].id
}

resource "aws_db_instance" "postgres" {
  identifier     = "${var.app_name}-postgres"
  engine         = "postgres"
  engine_version = "16.3"
  instance_class = "db.t3.medium" # Upgrade for production load

  allocated_storage     = 100
  max_allocated_storage = 1000 # Auto-scales up to 1TB
  storage_type          = "gp3"

  # AES-256 encryption at rest using our KMS key
  storage_encrypted = true
  kms_key_id        = aws_kms_key.phi_key.arn

  db_name  = "emr_platform"
  username = "emr_user"
  password = var.db_password

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.db.id]

  # HIPAA: automatic backups retained for 35 days
  backup_retention_period = 35
  backup_window           = "03:00-04:00" # 3am UTC
  maintenance_window      = "sun:04:00-sun:05:00"

  # Prevent accidental deletion
  deletion_protection      = true
  skip_final_snapshot      = false
  final_snapshot_identifier = "${var.app_name}-final-snapshot"

  # Performance Insights helps diagnose slow queries
  performance_insights_enabled = true

  # Enable automated minor version upgrades
  auto_minor_version_upgrade = true

  # HIPAA: enable enhanced monitoring
  monitoring_interval = 60
  monitoring_role_arn = aws_iam_role.rds_monitoring.arn
}

resource "aws_iam_role" "rds_monitoring" {
  name = "${var.app_name}-rds-monitoring"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Action    = "sts:AssumeRole"
      Effect    = "Allow"
      Principal = { Service = "monitoring.rds.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy_attachment" "rds_monitoring" {
  role       = aws_iam_role.rds_monitoring.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonRDSEnhancedMonitoringRole"
}

# ── AWS Cognito (User Authentication) ────────────────────────
resource "aws_cognito_user_pool" "main" {
  name = "${var.app_name}-users"

  # HIPAA: require MFA for all users
  mfa_configuration = "ON"

  software_token_mfa_configuration {
    enabled = true # TOTP authenticator apps (Google Authenticator, etc.)
  }

  # Password policy
  password_policy {
    minimum_length                   = 12
    require_uppercase                = true
    require_lowercase                = true
    require_numbers                  = true
    require_symbols                  = true
    temporary_password_validity_days = 1
  }

  # Account recovery
  account_recovery_setting {
    recovery_mechanism {
      name     = "verified_email"
      priority = 1
    }
  }

  # HIPAA: email verification required
  auto_verified_attributes = ["email"]

  # Advanced security (detects compromised credentials)
  user_pool_add_ons {
    advanced_security_mode = "ENFORCED"
  }

  # HIPAA: session validity (15 minutes per HIPAA recommendation)
  user_pool_tier = "ESSENTIALS"
}

resource "aws_cognito_user_pool_client" "api" {
  name         = "${var.app_name}-api-client"
  user_pool_id = aws_cognito_user_pool.main.id

  generate_secret = false # Mobile apps can't keep secrets
  explicit_auth_flows = [
    "ALLOW_USER_SRP_AUTH",
    "ALLOW_REFRESH_TOKEN_AUTH",
    "ALLOW_USER_PASSWORD_AUTH",
  ]

  access_token_validity  = 15   # 15 minutes
  id_token_validity      = 15   # 15 minutes
  refresh_token_validity = 1    # 1 day

  token_validity_units {
    access_token  = "minutes"
    id_token      = "minutes"
    refresh_token = "days"
  }
}

# ── S3 Bucket (Audit Logs, Attachments) ──────────────────────
resource "aws_s3_bucket" "app_data" {
  bucket = "${var.app_name}-data-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket_versioning" "app_data" {
  bucket = aws_s3_bucket.app_data.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "app_data" {
  bucket = aws_s3_bucket.app_data.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.phi_key.arn
    }
  }
}

resource "aws_s3_bucket_public_access_block" "app_data" {
  bucket                  = aws_s3_bucket.app_data.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# ── CloudTrail (Infrastructure Audit Log) ────────────────────
# Logs all AWS API calls — who created/deleted/modified what
resource "aws_cloudtrail" "main" {
  name                          = "${var.app_name}-trail"
  s3_bucket_name                = aws_s3_bucket.cloudtrail.id
  include_global_service_events = true
  is_multi_region_trail         = true
  enable_log_file_validation    = true # Detects if logs are tampered with
  kms_key_id                    = aws_kms_key.phi_key.arn

  depends_on = [aws_s3_bucket_policy.cloudtrail]
}

resource "aws_s3_bucket" "cloudtrail" {
  bucket = "${var.app_name}-cloudtrail-${data.aws_caller_identity.current.account_id}"
  force_destroy = false
}

resource "aws_s3_bucket_public_access_block" "cloudtrail" {
  bucket                  = aws_s3_bucket.cloudtrail.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_policy" "cloudtrail" {
  bucket = aws_s3_bucket.cloudtrail.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "AWSCloudTrailAclCheck"
        Effect = "Allow"
        Principal = { Service = "cloudtrail.amazonaws.com" }
        Action   = "s3:GetBucketAcl"
        Resource = aws_s3_bucket.cloudtrail.arn
      },
      {
        Sid    = "AWSCloudTrailWrite"
        Effect = "Allow"
        Principal = { Service = "cloudtrail.amazonaws.com" }
        Action   = "s3:PutObject"
        Resource = "${aws_s3_bucket.cloudtrail.arn}/AWSLogs/${data.aws_caller_identity.current.account_id}/*"
        Condition = {
          StringEquals = { "s3:x-amz-acl" = "bucket-owner-full-control" }
        }
      }
    ]
  })
}

# ── Outputs ───────────────────────────────────────────────────
# These values are displayed after terraform apply

output "database_endpoint" {
  description = "RDS PostgreSQL endpoint (use in DATABASE_URL)"
  value       = aws_db_instance.postgres.endpoint
  sensitive   = false
}

output "cognito_user_pool_id" {
  description = "Cognito User Pool ID (use in COGNITO_USER_POOL_ID)"
  value       = aws_cognito_user_pool.main.id
}

output "cognito_client_id" {
  description = "Cognito App Client ID (use in COGNITO_CLIENT_ID)"
  value       = aws_cognito_user_pool_client.api.id
}

output "kms_key_arn" {
  description = "KMS key ARN (use in KMS_KEY_ARN)"
  value       = aws_kms_key.phi_key.arn
}

output "s3_bucket" {
  description = "S3 bucket for app data"
  value       = aws_s3_bucket.app_data.bucket
}
