import { DividerBlock, FileUploadBlock, SignatureBlock } from "./CaptureAndLayoutBlocks";
import { DropdownBlock } from "./DropdownBlock";
import { HeadingTextBlock } from "./HeadingTextBlock";
import { ImageBlock, PdfBlock, PictureChoiceBlock, VideoBlock } from "./MediaBlocks";
import { PaymentBlock } from "./PaymentBlock";
import {
  MultiSelectBlock,
  RatingBlock,
  ScaleBlock,
  ToggleBlock,
} from "./RatingScaleToggleBlocks";
import { ShortTextBlock } from "./ShortTextBlock";
import { SingleChoiceBlock } from "./SingleChoiceBlock";
import {
  DateBlock,
  EmailBlock,
  LongTextBlock,
  NumberBlock,
  PhoneBlock,
  UrlBlock,
} from "./TextAndNumericBlocks";
import type { BlockRenderProps } from "./types";

/**
 * Modular block renderer dispatcher covering all 23 SpacePoint form block types.
 */
export function BlockRenderer(props: BlockRenderProps) {
  switch (props.block.type) {
    case "short_text":
      return <ShortTextBlock {...props} />;
    case "long_text":
      return <LongTextBlock {...props} />;
    case "email":
      return <EmailBlock {...props} />;
    case "phone":
      return <PhoneBlock {...props} />;
    case "number":
      return <NumberBlock {...props} />;
    case "url":
      return <UrlBlock {...props} />;
    case "date":
      return <DateBlock {...props} />;
    case "rating":
      return <RatingBlock {...props} />;
    case "scale":
      return <ScaleBlock {...props} />;
    case "toggle":
      return <ToggleBlock {...props} />;
    case "dropdown":
      return <DropdownBlock {...props} />;
    case "single_choice":
      return <SingleChoiceBlock {...props} />;
    case "multi_select":
      return <MultiSelectBlock {...props} />;
    case "picture_choice":
      return <PictureChoiceBlock {...props} />;
    case "file_upload":
      return <FileUploadBlock {...props} />;
    case "signature":
      return <SignatureBlock {...props} />;
    case "payment":
      return <PaymentBlock {...props} />;
    case "image":
      return <ImageBlock {...props} />;
    case "video":
      return <VideoBlock {...props} />;
    case "pdf":
      return <PdfBlock {...props} />;
    case "heading_text":
      return <HeadingTextBlock {...props} />;
    case "divider":
      return <DividerBlock {...props} />;
    case "hidden":
    case "page_break":
      return null;
  }
}
